package main

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestServiceReplacement(t *testing.T) {
	home := t.TempDir()
	t.Setenv("PLUG_SCHEDULER_HOME", "")
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	s := Store{filepath.Join(home, ".plug-scheduler")}
	var stop context.CancelFunc
	var done chan error
	defer func() {
		if stop != nil {
			stop()
			<-done
		}
	}()
	fail, denyStop := false, false
	registrations := 0
	// Run a real worker under a controlled service manager. No system registration.
	manager := supervisor{s, func(cmd string, args ...string) (string, error) {
		if cmd == "loginctl" {
			return "yes", nil
		}
		op := args[0]
		if cmd == "systemctl" {
			op = args[1]
		}
		switch op {
		case "/Create":
			registrations++
			if registrations > 1 {
				return "", errors.New("updates cannot register tasks")
			}
		case "start", "/Run":
			if fail {
				fail = false
				return "", errors.New("simulated startup failure")
			}
			var ctx context.Context
			ctx, stop = context.WithCancel(context.Background())
			done = make(chan error, 1)
			go func() { done <- s.serve(ctx) }()
		case "stop", "/End":
			if denyStop {
				return "", os.ErrPermission
			}
			stop()
			check(t, <-done)
			stop = nil
		}
		return "", nil
	}}
	service := func(command string) error { _, e := manager.service(Request{Command: command}, false); return e }
	check(t, service("install"))
	guide := s.path("AGENTS.md")
	if s.guideStatus() != "current" {
		t.Fatal("initial guide missing")
	}
	check(t, os.WriteFile(guide, []byte("Notes\n"+guideBegin+"\nold\n"+guideEnd+"\n"), 0600))
	if runtime.GOOS == "windows" {
		if registrations != 1 {
			t.Fatal("initial task missing")
		}
		denyStop = true
		if e := service("install"); !errors.Is(e, os.ErrPermission) || !s.running() {
			t.Fatalf("denied stop: %v", e)
		}
		denyStop = false
		// A blocked backup rename must not strand a stopped worker.
		blocked := s.installedBinary() + ".previous"
		check(t, os.Mkdir(blocked, 0700))
		if e := service("install"); e == nil || !s.running() {
			t.Fatalf("backup failure left worker stopped: %v", e)
		}
		check(t, os.Remove(blocked))
	}
	check(t, service("install"))
	if b, e := os.ReadFile(guide); e != nil || string(b) != "Notes\n"+managedGuide()+"\n" {
		t.Fatal("guide or local notes lost during update")
	}
	binary := s.path("bin", "scheduler")
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	prior := []byte("prior version marker")
	check(t, atomic(binary, prior))
	check(t, os.WriteFile(guide, []byte("Prior guide"), 0600))
	fail = true
	if e := service("install"); e == nil {
		t.Fatal("bad upgrade accepted")
	}
	if data, e := os.ReadFile(binary); e != nil || string(data) != string(prior) {
		t.Fatal("old worker binary not restored")
	}
	if b, e := os.ReadFile(guide); e != nil || string(b) != "Prior guide" {
		t.Fatal("failed replacement published new guide")
	}
	j := testJob(t, s.root)
	j.Schedule.At = time.Now().Add(1200 * time.Millisecond).Format(time.RFC3339Nano)
	request(t, s, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})
	waitFor(t, func() bool { _, e := os.Stat(s.path("output")); return e == nil })
	waitFor(t, func() bool { rs := history(t, s); return len(rs) == 1 && rs[0].State == "succeeded" })
	check(t, service("stop"))
	check(t, service("install"))
	check(t, service("stop"))
	check(t, service("start"))
	check(t, service("uninstall"))
	if _, e := os.Stat(binary); !os.IsNotExist(e) {
		t.Fatal("worker binary retained")
	}
	if s.read(j.ID).Job == nil || len(history(t, s)) != 1 {
		t.Fatal("missing retained data")
	}
}
func TestRetention(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	now := time.Now()
	st := State{}
	for _, days := range []int{1, 8, 31} {
		end := now.AddDate(0, 0, -days)
		r := &Record{ID: token(), Job: "Daily report", Start: &end, End: &end}
		st.Runs = append(st.Runs, r)
		log, e := s.openLog(r.Job, r.ID)
		check(t, e)
		_, e = log.Write([]byte(r.ID))
		check(t, e)
		check(t, log.file.Close())
		r.LogBytes = log.size
	}
	if !s.prune(&st, now) || len(st.Runs) != 2 {
		t.Fatal("metadata retention")
	}
	entries, e := os.ReadDir(s.path("logs"))
	check(t, e)
	if len(entries) != 1 || entries[0].Name() != "Daily report.log" {
		t.Fatal("log retention")
	}
	for i, r := range st.Runs {
		page, e := s.readLog(r, 0)
		check(t, e)
		if page["expired"] != (i == 1) || (i == 0 && page["text"] != r.ID) {
			t.Fatal(page)
		}
	}
}
