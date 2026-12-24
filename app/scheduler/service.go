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
	"syscall"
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

func internalCommand(ctx context.Context, name string, args ...string) *exec.Cmd {
	cmd := exec.CommandContext(ctx, name, args...)
	hideConsole(cmd)
	return cmd
}

// Windows creates a console before a console application's main runs.
// Use the system's headless console host for tasks on the signed-in desktop.
func desktopTaskAction(exe string, args ...string) (string, string, error) {
	host := filepath.Join(os.Getenv("SystemRoot"), "System32", "conhost.exe")
	if !filepath.IsAbs(host) {
		return "", "", errors.New("Windows system directory unavailable")
	}
	if _, err := os.Stat(host); err != nil {
		return "", "", err
	}
	parts := []string{"--headless", `"` + exe + `"`}
	for _, arg := range args {
		parts = append(parts, `"`+arg+`"`)
	}
	return host, strings.Join(parts, " "), nil
}

func tool(name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	b, e := internalCommand(ctx, name, args...).CombinedOutput()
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
func setStartup(out M, mode string) {
	if runtime.GOOS != "windows" {
		return
	}
	if mode == "" {
		mode = "boot"
	}
	out["startupMode"] = mode
	if mode == "signin" {
		out["startup"] = "At sign-in. Jobs run only while this account is signed in to Windows."
	}
}

func (s Store) taskName() string {
	return "PlugScheduler-" + digest([]byte(s.root))[:16]
}

// Older boot installers could remove both task and executable after the
// worker had persisted its ID. Never infer a lost registration from a stopped
// worker, an inaccessible task or a replacement still in progress.
func (s Store) rolledBackBoot(st *State) bool {
	if runtime.GOOS != "windows" || st.Installation == "" || st.StartupMode == "signin" || st.Draining || os.Getenv("PLUG_SCHEDULER_HOME") != "" {
		return false
	}
	home, err := os.UserHomeDir()
	if err != nil || !strings.EqualFold(s.root, filepath.Join(home, ".plug-scheduler")) {
		return false
	}
	for _, path := range []string{s.installedBinary(), s.installedBinary() + ".previous"} {
		if _, err := os.Lstat(path); !os.IsNotExist(err) {
			return false
		}
	}
	if s.running() {
		return false
	}
	out, err := tool("schtasks.exe", "/Query", "/TN", s.taskName())
	// schtasks returns exit code 1 for both denied and missing tasks.
	return err != nil && strings.Contains(out, syscall.ENOENT.Error())
}

func (s supervisor) manageTask(op, mode string) error {
	account, e := user.Current()
	if e != nil {
		return e
	}
	if runtime.GOOS == "windows" {
		name := s.taskName()
		args := map[string][]string{"start": {"/Run", "/TN", name}, "stop": {"/End", "/TN", name}, "remove": {"/Delete", "/TN", name, "/F"}}[op]
		if op == "register" {
			path := s.path("startup.xml")
			// RestartOnFailure cannot recover a failed S4U logon before serve starts.
			// Repeat at sign-in while the domain becomes reachable over VPN.
			boot, logon, argsXML := "<BootTrigger><Enabled>true</Enabled></BootTrigger>", "S4U", "serve"
			retry := "<Repetition><Interval>PT3M</Interval><Duration>PT20M</Duration><StopAtDurationEnd>false</StopAtDurationEnd></Repetition>"
			// A task registered by an elevated administrator otherwise may give
			// the same account only read permission in non-elevated SSH sessions.
			registration := "<RegistrationInfo><SecurityDescriptor>D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;FRFX;;;" + xmlText(account.Uid) + ")</SecurityDescriptor></RegistrationInfo>"
			command := s.installedBinary()
			if mode == "signin" {
				registration = ""
				boot, retry = "", ""
				logon = "InteractiveToken"
				var err error
				command, argsXML, err = desktopTaskAction(command, "serve")
				if err != nil {
					return err
				}
			}
			trigger := boot + "<LogonTrigger>" + retry + "<Enabled>true</Enabled><UserId>" + xmlText(account.Uid) + "</UserId></LogonTrigger>"
			data := `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
` + registration + `<Triggers>` + trigger + `</Triggers>
<Principals><Principal id="user"><UserId>` + xmlText(account.Uid) + `</UserId><LogonType>` + logon + `</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><StartWhenAvailable>true</StartWhenAvailable><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>10</Count></RestartOnFailure></Settings>
<Actions Context="user"><Exec><Command>` + xmlText(command) + `</Command><Arguments>` + xmlText(argsXML) + `</Arguments></Exec></Actions>
</Task>`
			if e := atomic(path, taskXML(data)); e != nil {
				return e
			}
			defer os.Remove(path)
			args = []string{"/Create", "/TN", name, "/XML", path, "/F"}
		}
		_, e = s.tool("schtasks.exe", args...)
		if e != nil {
			if mode == "signin" {
				return fmt.Errorf("Windows sign-in task %s failed for %s: %w", op, account.Username, e)
			}
			if (op == "start" || op == "stop") && (errors.Is(e, os.ErrPermission) || strings.Contains(strings.ToLower(e.Error()), "access is denied")) {
				return fmt.Errorf("Windows denied %s on %s. Ask a local administrator to grant %s read and execute permission on the existing task. %w", op, name, account.Username, e)
			}
			if op == "register" && (errors.Is(e, os.ErrPermission) || strings.Contains(strings.ToLower(e.Error()), "access is denied")) {
				return fmt.Errorf("Windows requires administrator rights to register the boot task for %s. Remote installs cannot request approval. Choose At sign-in for a new install, or retry locally as the same account with administrator approval. %w", account.Username, e)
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
	timeout := 8 * time.Second
	if running && runtime.GOOS == "windows" {
		timeout = 30 * time.Second
	}
	until := time.Now().Add(timeout)
	for time.Now().Before(until) {
		b, _ := os.ReadFile(s.path("ready"))
		if (!running || string(b) == readyVersion || string(b) == conversationsVersion || string(b) == trackedVersion || string(b) == namedVersion || string(b) == desktopVersion || string(b) == version) && s.running() == running {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	if running {
		return fmt.Errorf("worker did not report ready within %s. Inspect startup permissions and service logs", timeout)
	}
	return fmt.Errorf("worker did not stop within %s", timeout)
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
	var prior, mode string
	var pending []Record
	e = s.transaction(func(st *State) (bool, error) {
		if s.rolledBackBoot(st) {
			st.Installation, st.StartupMode = "", ""
		}
		prior = st.Installation
		mode = st.StartupMode
		if prior == "" {
			mode = q.StartupMode
		} else if q.StartupMode != "" && q.StartupMode != mode && !(mode == "" && q.StartupMode == "boot") {
			return false, errors.New("uninstall before changing startup mode")
		}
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
		if e = s.manageTask("stop", mode); e != nil {
			return nil, e
		}
		if e = s.wait(false); e != nil {
			return nil, e
		}
	}
	if len(turns) > 0 {
		if e = s.recordTurns(turns, prior); e != nil {
			if running {
				_ = s.manageTask("start", mode)
			}
			return nil, e
		}
	}
	if !s.running() {
		os.Remove(s.path("ready"))
	}
	switch q.Command {
	case "stop":
		return s.infoState("stopped", mode), nil
	case "uninstall":
		if e = s.manageTask("remove", mode); e != nil {
			return nil, e
		}
		if e = os.Remove(binary); e != nil {
			return nil, e
		}
		e = s.transaction(func(st *State) (bool, error) { st.Installation = ""; st.StartupMode = ""; return true, nil })
		return s.info(), e
	case "install":
		e = s.replace(binary, prior != "", running, mode)
	case "start":
		if !running {
			e = s.manageTask("start", mode)
			if e == nil {
				e = s.wait(true)
			}
		}
	}
	if e != nil {
		return nil, e
	}
	return s.infoState("running", mode), nil
}
func (s Store) infoState(state, mode string) M {
	out := s.info()
	out["state"] = state
	setStartup(out, mode)
	return out
}
func (s supervisor) replace(binary string, existing, running bool, mode string) (err error) {
	// Restore service even if the first file operation fails after stopping.
	defer func() {
		if err != nil && existing && running && !s.running() {
			if e := s.manageTask("start", mode); e != nil {
				err = errors.Join(err, e)
			} else {
				err = errors.Join(err, s.wait(true))
			}
		}
	}()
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
	registered, committed := false, false
	defer func() {
		if err == nil || committed {
			os.Remove(backup)
			// Publish only for the committed worker, including deferred sign-in.
			if guideErr := s.syncGuide(); guideErr != nil {
				err = errors.Join(err, fmt.Errorf("worker installed but guide update failed: %w", guideErr))
			}
			return
		}
		if s.running() {
			stopErr := s.manageTask("stop", mode)
			if waitErr := s.wait(false); waitErr != nil {
				err = errors.Join(err, stopErr, waitErr)
				return
			}
		}
		if registered && !existing {
			if removeErr := s.manageTask("remove", mode); removeErr != nil {
				err = errors.Join(err, removeErr)
				return
			}
			// The worker can write its ID before the ready handshake completes.
			err = errors.Join(err, s.transaction(func(st *State) (bool, error) {
				st.Installation, st.StartupMode = "", ""
				return true, nil
			}))
		}
		if removeErr := os.Remove(binary); removeErr != nil && !os.IsNotExist(removeErr) {
			err = errors.Join(err, removeErr)
		}
		if existing {
			if e := os.Rename(backup, binary); e != nil {
				running = false // No verified worker to restart.
				err = errors.Join(err, e)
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
	if !existing || runtime.GOOS != "windows" || mode == "signin" {
		if e = s.manageTask("register", mode); e != nil {
			return e
		}
		registered = true
	}
	e = s.manageTask("start", mode)
	if e == nil {
		e = s.wait(true)
	}
	if e != nil && (existing || mode != "signin") {
		return e
	}
	// A new interactive task can register over SSH without a desktop session.
	// Keep its identity so status, start and uninstall work before first sign-in.
	if mode == "signin" {
		if saveErr := s.transaction(func(st *State) (bool, error) {
			if st.Installation == "" {
				st.Installation = token()
				st.Version = version
			}
			st.StartupMode = mode
			return true, nil
		}); saveErr != nil {
			return saveErr
		}
		if e != nil {
			committed = true
			return fmt.Errorf("Sign-in task installed, but startup was not confirmed. Sign in to Windows or retry Start, then check status. %w", e)
		}
		return nil
	}
	return s.transaction(func(st *State) (bool, error) {
		if st.Installation == "" {
			return false, errors.New("missing worker identity")
		}
		return false, nil
	})
}
