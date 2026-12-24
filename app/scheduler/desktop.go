package main

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/gofrs/flock"
	"os"
	"os/user"
	"path/filepath"
	"runtime"
	"time"
)

// Keep argv out of task XML. The signed-in helper runs the same executor as
// Background, writing directly to the run's normal bounded log.
type launchRequest struct {
	Job             Job
	Run             Record
	Until, Deadline time.Time
}

func desktopLaunch(dir string) error {
	helper := flock.New(filepath.Join(dir, "helper.lock"))
	ok, err := helper.TryLock()
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("desktop helper already active")
	}
	defer helper.Unlock()
	claimed := filepath.Join(dir, "claimed")
	if err = os.Rename(filepath.Join(dir, "pending"), claimed); err != nil {
		return err
	}
	data, err := os.ReadFile(claimed)
	if err != nil {
		return err
	}
	var q launchRequest
	if err = json.Unmarshal(data, &q); err != nil {
		return err
	}
	if !q.Job.Action.desktop() || q.Job.ID != q.Run.Job || (q.Run.Mode != "desktop" && !q.Run.Desktop) || !time.Now().Before(q.Until) {
		return errors.New("invalid or expired desktop request")
	}
	ctx, cancel := context.WithDeadline(context.Background(), q.Deadline)
	defer cancel()
	owner := flock.New(filepath.Join(dir, "owner.lock"))
	// Cancellation and abrupt worker exit both release the per-run owner lock.
	watch := func() bool {
		free, err := owner.TryLock()
		if free {
			owner.Unlock()
		}
		if free || err != nil {
			cancel()
			return false
		}
		return true
	}
	if !watch() {
		return context.Canceled
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		ticker := time.NewTicker(100 * time.Millisecond)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if !watch() {
					return
				}
			}
		}
	}()
	result := (Store{filepath.Dir(dir)}).executeLocal(task{q.Run, q.Job, ctx, cancel})
	cancel()
	<-done
	b, err := json.Marshal(result)
	if err != nil {
		return err
	}
	return atomic(filepath.Join(dir, "result"), b)
}

func (s Store) desktop(t task) Record {
	r := t.run
	fail := func(err error) Record {
		if t.ctx.Err() != nil {
			r.finishContext(t.ctx)
		} else {
			r.finish("failed", err.Error())
		}
		return r
	}
	if t.ctx.Err() != nil {
		return fail(t.ctx.Err())
	}
	dir := s.path("desktop-" + r.ID)
	if err := os.Mkdir(dir, 0700); err != nil {
		return fail(err)
	}
	defer os.RemoveAll(dir)
	owner := flock.New(filepath.Join(dir, "owner.lock"))
	if err := owner.Lock(); err != nil {
		return fail(err)
	}
	defer owner.Unlock()
	deadline, _ := t.ctx.Deadline()
	until := time.Now().Add(30 * time.Second)
	if deadline.Before(until) {
		until = deadline
	}
	data, e := json.Marshal(launchRequest{t.job, r, until, deadline})
	if e != nil {
		return fail(e)
	}
	pending := filepath.Join(dir, "pending")
	if e = atomic(pending, data); e != nil {
		return fail(e)
	}
	self, e := os.Executable()
	if e != nil {
		return fail(e)
	}
	account, e := user.Current()
	if e != nil {
		return fail(e)
	}
	if runtime.GOOS == "windows" {
		command, args, e := desktopTaskAction(self, "desktop-launch", dir)
		if e != nil {
			return fail(e)
		}
		name := "PlugScheduler-Desktop-" + r.ID
		path := filepath.Join(dir, "task.xml")
		xml := `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.3" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
<Principals><Principal id="user"><UserId>` + xmlText(account.Uid) + `</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
<Settings><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit></Settings>
<Actions Context="user"><Exec><Command>` + xmlText(command) + `</Command><Arguments>` + xmlText(args) + `</Arguments></Exec></Actions>
</Task>`
		if e = atomic(path, taskXML(xml)); e != nil {
			return fail(e)
		}
		if _, e = tool("schtasks.exe", "/Create", "/TN", name, "/XML", path); e != nil {
			return fail(e)
		}
		defer tool("schtasks.exe", "/Delete", "/TN", name, "/F")
		if t.ctx.Err() != nil {
			return fail(t.ctx.Err())
		}
		_, e = tool("schtasks.exe", "/Run", "/TN", name)
	} else {
		session, err := tool("loginctl", "show-user", account.Uid, "-p", "Display", "--value")
		if err != nil || session == "" {
			return fail(errors.New("No graphical login for " + account.Username))
		}
		kind, err := tool("loginctl", "show-session", session, "-p", "Type", "--value")
		if err != nil || (kind != "x11" && kind != "wayland") {
			return fail(errors.New("No graphical login for " + account.Username))
		}
		_, e = tool("systemd-run", "--user", "--collect", "--property=Type=exec", "--property=ExitType=cgroup", "--", self, "desktop-launch", dir)
	}

	// A launch timeout only applies until the helper claims the request.
	// After that, wait for it to reap the process tree before releasing the job.
	if e != nil && os.Remove(pending) == nil {
		return fail(fmt.Errorf("Check the desktop login for %s. %w", account.Username, e))
	}
	return s.waitDesktop(t, dir, owner, until)
}

func (s Store) waitDesktop(t task, dir string, owner *flock.Flock, until time.Time) Record {
	r := t.run
	pending := filepath.Join(dir, "pending")
	helper := flock.New(filepath.Join(dir, "helper.lock"))
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		if t.ctx.Err() != nil && owner.Locked() {
			owner.Unlock()
		}
		if _, err := os.Stat(pending); os.IsNotExist(err) {
			// The helper locks before claiming and unlocks after publishing.
			free, err := helper.TryLock()
			if free {
				helper.Unlock()
			}
			if free || err != nil {
				if readDesktopResult(dir, &r) {
					return r
				}
				s.recoverLog(&r)
				if t.ctx.Err() != nil {
					r.finishContext(t.ctx)
				} else {
					r.finish("unknown", "Desktop helper exited without a result. Check the desktop before retrying.")
				}
				return r
			}
		} else if t.ctx.Err() != nil || !time.Now().Before(until) {
			if err := os.Remove(pending); !os.IsNotExist(err) {
				if t.ctx.Err() != nil {
					r.finishContext(t.ctx)
				} else {
					r.finish("failed", "Desktop unavailable. Sign in on the target machine.")
				}
				return r
			}
		}
		<-ticker.C
	}
}

func readDesktopResult(dir string, r *Record) bool {
	data, err := os.ReadFile(filepath.Join(dir, "result"))
	var result Record
	if err != nil || json.Unmarshal(data, &result) != nil || result.ID != r.ID || result.Job != r.Job || result.End == nil {
		return false
	}
	*r = result
	return true
}

// On restart the old worker's owner lock is gone. Wait for the helper to
// cancel its process before allowing another run or pruning its log.
func (s Store) recoverDesktop(r *Record) (waiting bool) {
	if id, err := hex.DecodeString(r.ID); err != nil || len(id) != 16 {
		return false
	}
	dir := s.path("desktop-" + r.ID)
	info, err := os.Lstat(dir)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return false
	}
	os.Remove(filepath.Join(dir, "pending"))
	helper := flock.New(filepath.Join(dir, "helper.lock"))
	if ok, err := helper.TryLock(); err != nil || !ok {
		return true
	}
	helper.Unlock()
	readDesktopResult(dir, r)
	if runtime.GOOS == "windows" {
		if _, err := os.Stat(filepath.Join(dir, "task.xml")); err == nil {
			tool("schtasks.exe", "/Delete", "/TN", "PlugScheduler-Desktop-"+r.ID, "/F")
		}
	}
	os.RemoveAll(dir)
	return false
}
