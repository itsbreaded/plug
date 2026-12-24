package main

import (
	"context"
	"github.com/gofrs/flock"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestExecutionModes(t *testing.T) {
	j := testJob(t, t.TempDir())
	for _, mode := range []string{"", "background", "desktop", "interactive", "batch", "other"} {
		j.Action.Mode = mode
		_, err := decode(asJSON(t, j))
		if (err == nil) != (mode == "" || mode == "background" || mode == "desktop") {
			t.Fatalf("%q: %v", mode, err)
		}
	}
	j.Action.Mode = "desktop"
	st := State{}
	r := st.add(Definition{Job: &j}, time.Now(), "manual", "req")
	if r.Mode != "desktop" {
		t.Fatal("run lost its execution mode")
	}
	s := Store{j.Cwd}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if got := s.desktop(task{ctx: ctx, run: *r, job: j}); got.State != "canceled" {
		t.Fatal(got)
	}
	files, e := os.ReadDir(j.Cwd)
	check(t, e)
	if len(files) != 0 {
		t.Fatal("launch files left behind")
	}
}

func desktopFixture(t *testing.T, s Store, j Job, r Record, timeout time.Duration) (string, *flock.Flock) {
	t.Helper()
	if !j.Action.Desktop {
		j.Action.Mode = "desktop"
		r.Mode = "desktop"
	}
	until := time.Now().Add(timeout)
	dir := s.path("desktop-" + r.ID)
	check(t, os.Mkdir(dir, 0700))
	owner := flock.New(filepath.Join(dir, "owner.lock"))
	check(t, owner.Lock())
	t.Cleanup(func() { owner.Unlock() })
	q := launchRequest{Job: j, Run: r, Until: until, Deadline: until}
	check(t, atomic(filepath.Join(dir, "pending"), []byte(asJSON(t, q))))
	return dir, owner
}

func TestDesktopClaim(t *testing.T) {
	for _, tc := range []struct {
		arg, state string
		limit      time.Duration
	}{
		{"fail", "failed", time.Minute}, {"wait", "timed out", time.Second}, {"large", "succeeded", time.Minute},
	} {
		s := Store{t.TempDir()}
		check(t, s.init())
		j := testJob(t, s.root)
		j.Action.Args[2] = tc.arg
		r := Record{Job: j.ID, ID: token(), Trigger: "manual"}
		dir, owner := desktopFixture(t, s, j, r, tc.limit)
		check(t, desktopLaunch(dir))
		if desktopLaunch(dir) == nil {
			t.Fatal("second launch accepted")
		}
		result := s.waitDesktop(task{ctx: context.Background(), run: r}, dir, owner, time.Now())
		if result.State != tc.state || result.LogBytes == 0 || result.Code == nil || (tc.arg == "fail" && *result.Code != 17) || (tc.arg == "large" && !result.Truncated) {
			t.Fatal(result)
		}
	}
}
func TestDesktopMissingHelper(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	j := testJob(t, s.root)
	r := Record{Job: j.ID, ID: token(), Mode: "desktop", State: "running"}
	dir, owner := desktopFixture(t, s, j, r, time.Minute)
	run := task{run: r, job: j, ctx: context.Background()}
	result := s.waitDesktop(run, dir, owner, time.Now().Add(-time.Second))
	if result.State != "failed" || desktopLaunch(dir) == nil {
		t.Fatal("unclaimed request still launchable", result)
	}
	r.ID = token()
	dir, owner = desktopFixture(t, s, j, r, time.Minute)
	run.run = r
	check(t, os.Rename(filepath.Join(dir, "pending"), filepath.Join(dir, "claimed")))
	if got := s.waitDesktop(run, dir, owner, time.Now()); got.State != "unknown" {
		t.Fatal(got)
	}
	if _, err := os.Stat(s.path("output")); !os.IsNotExist(err) {
		t.Fatal("unexpected fallback execution")
	}
}

func TestDesktopWorkerLoss(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	j := testJob(t, s.root)
	j.Action.Args[2] = "wait"
	r := Record{Job: j.ID, ID: token(), Mode: "desktop", State: "running", Trigger: "manual"}
	dir, owner := desktopFixture(t, s, j, r, time.Minute)
	done := make(chan error, 1)
	go func() { done <- desktopLaunch(dir) }()
	waitFor(t, func() bool { _, err := os.Stat(s.logPath(j.ID)); return err == nil })
	if !s.recoverDesktop(&r) {
		t.Fatal("released an active run")
	}
	check(t, owner.Unlock())
	select {
	case err := <-done:
		check(t, err)
	case <-time.After(5 * time.Second):
		t.Fatal("helper ignored worker exit")
	}
	if s.recoverDesktop(&r) || r.State != "canceled" {
		t.Fatal(r)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatal("stale helper files")
	}
}
