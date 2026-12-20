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
	fail := false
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
			stop()
			check(t, <-done)
			stop = nil
		}
		return "", nil
	}}
	service := func(command string) error { _, e := manager.service(Request{Command: command}, false); return e }
	check(t, service("install"))
	check(t, service("install"))
	binary := s.path("bin", "scheduler")
	if runtime.GOOS == "windows" {
		binary += ".exe"
	}
	prior := []byte("prior version marker")
	check(t, atomic(binary, prior))
	fail = true
	if e := service("install"); e == nil {
		t.Fatal("bad upgrade accepted")
	}
	if data, e := os.ReadFile(binary); e != nil || string(data) != string(prior) {
		t.Fatal("old worker binary not restored")
	}
	j := testJob(t, s.root)
	j.Schedule.At = time.Now().Add(1200 * time.Millisecond).Format(time.RFC3339Nano)
	request(t, s, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})
	waitFor(t, func() bool { _, e := os.Stat(s.path("output")); return e == nil })
	waitFor(t, func() bool { rs := history(t, s); return len(rs) == 1 && rs[0].State == "succeeded" })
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
		r := &Record{ID: token(), End: &end}
		st.Runs = append(st.Runs, r)
		check(t, os.WriteFile(s.path("logs", r.ID+".log"), []byte("output"), 0600))
	}
	if !s.prune(&st, now) || len(st.Runs) != 2 {
		t.Fatal("metadata retention")
	}
	entries, e := os.ReadDir(s.path("logs"))
	check(t, e)
	if len(entries) != 1 || entries[0].Name() != st.Runs[0].ID+".log" {
		t.Fatal("log retention")
	}
}
