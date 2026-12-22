package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"fmt"
	"github.com/gofrs/flock"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"strings"
	"time"
	"unicode/utf16"
)

func serviceCommand(command string) bool {
	switch command {
	case "install", "uninstall", "start", "stop":
		return true
	}
	return false
}

type supervisor struct {
	Store
	tool func(string, ...string) (string, error)
}

func tool(name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	b, e := exec.CommandContext(ctx, name, args...).CombinedOutput()
	out := strings.TrimSpace(string(b))
	if e != nil {
		return out, fmt.Errorf("%s: %w. %s", name, e, out)
	}
	return out, nil
}
func xmlText(s string) string { var b bytes.Buffer; xml.EscapeText(&b, []byte(s)); return b.String() }
func taskXML(data string) []byte {
	// schtasks imports the file as wide text. Keep the BOM, declaration
	// and payload consistent, including non-ASCII profile paths.
	units := utf16.Encode([]rune("\ufeff" + data))
	payload := make([]byte, 2*len(units))
	for i, unit := range units {
		binary.LittleEndian.PutUint16(payload[2*i:], unit)
	}
	return payload
}
func (s supervisor) manage(op string) error {
	account, e := user.Current()
	if e != nil {
		return e
	}
	if runtime.GOOS == "windows" {
		name := "PlugScheduler-" + digest([]byte(s.root))[:16]
		args := map[string][]string{"start": {"/Run", "/TN", name}, "stop": {"/End", "/TN", name}, "remove": {"/Delete", "/TN", name, "/F"}}[op]
		if op == "register" {
			path := s.path("startup.xml")
			data := `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Triggers><BootTrigger><Enabled>true</Enabled></BootTrigger></Triggers>
<Principals><Principal id="user"><UserId>` + xmlText(account.Uid) + `</UserId><LogonType>S4U</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>10</Count></RestartOnFailure></Settings>
<Actions Context="user"><Exec><Command>` + xmlText(s.path("bin", "scheduler.exe")) + `</Command><Arguments>serve</Arguments></Exec></Actions>
</Task>`
			if e := atomic(path, taskXML(data)); e != nil {
				return e
			}
			defer os.Remove(path)
			args = []string{"/Create", "/TN", name, "/XML", path, "/F"}
		}
		_, e = s.tool("schtasks.exe", args...)
		if e != nil {
			if op == "register" && (errors.Is(e, os.ErrPermission) || strings.Contains(strings.ToLower(e.Error()), "access is denied")) {
				return fmt.Errorf("Windows requires administrator rights to register the boot task for %s. Remote installs cannot request approval. Open Plug on the target PC and retry Install locally with administrator approval under the same account. If blocked, contact IT. %w", account.Username, e)
			}
			return fmt.Errorf("Windows boot task %s failed for %s: %w", op, account.Username, e)
		}
		return nil
	}
	const unit = "plug-scheduler.service"
	home, e := os.UserHomeDir()
	if e != nil {
		return e
	}
	path := filepath.Join(home, ".config", "systemd", "user", unit)
	system := func(args ...string) error {
		_, e := s.tool("systemctl", append([]string{"--user"}, args...)...)
		return e
	}
	switch op {
	case "register":
		linger, e := s.tool("loginctl", "show-user", account.Username, "-p", "Linger", "--value")
		if e != nil || linger != "yes" {
			return fmt.Errorf("enable boot operation with loginctl enable-linger %s and verify systemctl --user", account.Username)
		}
		if e = os.MkdirAll(filepath.Dir(path), 0700); e != nil {
			return e
		}
		data := "[Unit]\nDescription=Plug Scheduler\n[Service]\nExecStart=%h/.plug-scheduler/bin/scheduler serve\nRestart=on-failure\nRestartSec=10\n[Install]\nWantedBy=default.target\n"
		if e = atomic(path, []byte(data)); e != nil {
			return e
		}
		if e = system("daemon-reload"); e != nil {
			return e
		}
		return system("enable", unit)
	case "remove":
		if e = system("disable", unit); e != nil {
			return e
		}
		if e = os.Remove(path); e != nil {
			return e
		}
		return system("daemon-reload")
	default:
		return system(op, unit)
	}
}
func (s Store) wait(running bool) error {
	until := time.Now().Add(8 * time.Second)
	for time.Now().Before(until) {
		b, _ := os.ReadFile(s.path("ready"))
		if (!running || string(b) == readyVersion || string(b) == desktopVersion || string(b) == version) && s.running() == running {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return errors.New("worker did not reach requested state. Inspect startup permissions and service logs")
}
func (s supervisor) service(q Request, rpc bool) (M, error) {
	if os.Getenv("PLUG_SCHEDULER_HOME") != "" {
		return nil, errors.New("custom roots use serve with an external supervisor")
	}
	if e := s.init(); e != nil {
		return nil, e
	}
	lock := flock.New(s.path("service.lock"))
	ok, e := lock.TryLock()
	if e != nil {
		return nil, e
	}
	if !ok {
		return nil, errors.New("service operation in progress")
	}
	defer lock.Unlock()
	var prior string
	var pending []Record
	e = s.transaction(func(st *State) (bool, error) {
		prior = st.Installation
		if rpc && q.Installation != prior {
			return false, errors.New("installation changed. Refresh before continuing")
		}
		if prior == "" && q.Command != "install" {
			return false, errors.New("install the worker first")
		}
		if q.Command != "start" {
			for _, r := range st.Runs {
				if r.End != nil {
					continue
				}
				if runtime.GOOS != "windows" || q.Command != "install" || r.Mode != "interactive" || r.Cancel || r.Terminal == "" {
					return false, errActive
				}
				pending = append(pending, *r)
			}
		}
		st.Draining = true
		return true, nil
	})
	if e != nil {
		return nil, e
	}
	defer func() {
		s.transaction(func(st *State) (bool, error) { st.Draining = false; return true, nil })
		s.notify()
	}()
	// Older Windows workers keep monitoring completed turns until the
	// terminal exits. Only replace them after verifying every pending turn.
	var turns []completedTurn
	for _, r := range pending {
		turn, ok := s.completedInteractive(r, prior)
		if !ok {
			return nil, errActive
		}
		turns = append(turns, turn)
	}
	binary := s.installedBinary()
	running := s.running()
	if running && q.Command != "start" {
		if e = s.manage("stop"); e != nil {
			return nil, e
		}
		if e = s.wait(false); e != nil {
			return nil, e
		}
	}
	if len(turns) > 0 {
		if e = s.recordTurns(turns, prior); e != nil {
			if running {
				_ = s.manage("start")
			}
			return nil, e
		}
	}
	if !s.running() {
		os.Remove(s.path("ready"))
	}
	switch q.Command {
	case "stop":
		return s.infoState("stopped"), nil
	case "uninstall":
		if e = s.manage("remove"); e != nil {
			return nil, e
		}
		if e = os.Remove(binary); e != nil {
			return nil, e
		}
		e = s.transaction(func(st *State) (bool, error) { st.Installation = ""; return true, nil })
		return s.info(), e
	case "install":
		e = s.replace(binary, prior != "", running)
	case "start":
		if !running {
			e = s.manage("start")
			if e == nil {
				e = s.wait(true)
			}
		}
	}
	if e != nil {
		return nil, e
	}
	return s.infoState("running"), nil
}
func (s Store) infoState(state string) M { out := s.info(); out["state"] = state; return out }
func (s supervisor) replace(binary string, existing, running bool) (err error) {
	self, e := os.Executable()
	if e != nil {
		return e
	}
	backup := binary + ".previous"
	if existing {
		if e = os.Rename(binary, backup); e != nil {
			return e
		}
	}
	registered := false
	defer func() {
		if err == nil {
			os.Remove(backup)
			return
		}
		if s.running() {
			s.manage("stop")
			s.wait(false)
		}
		if registered && !existing {
			s.manage("remove")
		}
		os.Remove(binary)
		if existing {
			if e := os.Rename(backup, binary); e != nil {
				err = errors.Join(err, e)
				return
			}
			if running {
				err = errors.Join(err, s.manage("start"), s.wait(true))
			}
		}
	}()
	if self == binary {
		self = backup
	}
	data, e := os.ReadFile(self)
	if e != nil {
		return e
	}
	if e = atomic(binary, data); e != nil {
		return e
	}
	if e = os.Chmod(binary, 0700); e != nil {
		return e
	}
	check, e := os.ReadFile(binary)
	if e != nil || digest(check) != digest(data) {
		return errors.New("installed artifact verification failed")
	}
	if e = s.manage("register"); e != nil {
		return e
	}
	registered = true
	if e = s.manage("start"); e != nil {
		return e
	}
	if e = s.wait(true); e != nil {
		return e
	}
	return s.transaction(func(st *State) (bool, error) {
		if st.Installation == "" {
			return false, errors.New("missing worker identity")
		}
		return false, nil
	})
}
