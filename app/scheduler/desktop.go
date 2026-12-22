package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
	"time"
)

// Only the helper runs in the login session. Keep arbitrary argv out of task
// XML and systemd command parsing, and acknowledge Start, not task submission.
type launchRequest struct {
	Program, Cwd string
	Args, RunEnv []string
	Until        time.Time
}

func desktopLaunch(dir string) error {
	pending := filepath.Join(dir, "pending")
	data, e := os.ReadFile(pending)
	if e != nil {
		return e
	}
	var q launchRequest
	if e = json.Unmarshal(data, &q); e != nil {
		return e
	}
	if e = os.Rename(pending, filepath.Join(dir, "claimed")); e != nil {
		return e
	}
	msg := "Launch request expired"
	if time.Now().Before(q.Until) {
		cmd := exec.Command(q.Program, q.Args...)
		cmd.Dir = q.Cwd
		cmd.Env = append(cmd.Environ(), q.RunEnv...)
		if e = cmd.Start(); e != nil {
			msg = e.Error()
		} else {
			cmd.Process.Release()
			msg = ""
		}
	}
	return atomic(filepath.Join(dir, "result"), []byte(msg))
}

func (s Store) desktop(parent context.Context, program string, args []string, cwd string, runEnv []string) (string, string) {
	ctx, cancel := context.WithTimeout(parent, 15*time.Second)
	defer cancel()
	dir, e := os.MkdirTemp(s.root, "desktop-")
	if e != nil {
		return "failed", e.Error()
	}
	defer os.RemoveAll(dir)
	until, _ := ctx.Deadline()
	data, e := json.Marshal(launchRequest{Program: program, Cwd: cwd, Args: args, RunEnv: runEnv, Until: until})
	if e != nil {
		return "failed", e.Error()
	}
	pending := filepath.Join(dir, "pending")
	if e = atomic(pending, data); e != nil {
		return "failed", e.Error()
	}
	self, e := os.Executable()
	if e != nil {
		return "failed", e.Error()
	}
	account, e := user.Current()
	if e != nil {
		return "failed", e.Error()
	}
	if ctx.Err() != nil {
		return "canceled", "Canceled before launch"
	}
	if runtime.GOOS == "windows" {
		name := "PlugScheduler-Desktop-" + token()
		path := filepath.Join(dir, "task.xml")
		xml := `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Principals><Principal id="user"><UserId>` + xmlText(account.Uid) + `</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
<Actions Context="user"><Exec><Command>` + xmlText(self) + `</Command><Arguments>desktop-launch &quot;` + xmlText(dir) + `&quot;</Arguments></Exec></Actions>
</Task>`
		if e = atomic(path, taskXML(xml)); e != nil {
			return "failed", e.Error()
		}
		if _, e = tool("schtasks.exe", "/Create", "/TN", name, "/XML", path); e != nil {
			return "failed", e.Error()
		}
		defer tool("schtasks.exe", "/Delete", "/TN", name, "/F")
		if ctx.Err() != nil {
			return "canceled", "Canceled before launch"
		}
		_, e = tool("schtasks.exe", "/Run", "/TN", name)
	} else {
		session, err := tool("loginctl", "show-user", account.Uid, "-p", "Display", "--value")
		if err != nil || session == "" {
			return "failed", "No graphical login for " + account.Username
		}
		kind, err := tool("loginctl", "show-session", session, "-p", "Type", "--value")
		if err != nil || (kind != "x11" && kind != "wayland") {
			return "failed", "No graphical login for " + account.Username
		}
		_, e = tool("systemd-run", "--user", "--collect", "--property=Type=exec", "--property=ExitType=cgroup", "--", self, "desktop-launch", dir)
	}
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		if b, err := os.ReadFile(filepath.Join(dir, "result")); err == nil {
			if len(b) > 0 {
				return "failed", string(b)
			}
			return "launched", "Started on the signed-in desktop. Output and exit status are not tracked."
		}
		if e != nil || ctx.Err() != nil {
			// A late helper must claim the pending file before it may start anything.
			if os.Remove(pending) != nil {
				return "unknown", "Launch unconfirmed. Check the desktop before retrying."
			}
			if e != nil {
				return "failed", fmt.Sprintf("Check the desktop login for %s. %v", account.Username, e)
			}
			if errors.Is(parent.Err(), context.Canceled) {
				return "canceled", "Canceled before launch"
			}
			return "failed", "Desktop unavailable. Sign in as " + account.Username + " on the target machine."
		}
		select {
		case <-ticker.C:
		case <-ctx.Done():
		}
	}
}
