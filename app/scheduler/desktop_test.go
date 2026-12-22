package main

import (
	"context"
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
	if state, _ := s.desktop(ctx, "missing", nil, j.Cwd, r.runEnv()); state != "canceled" {
		t.Fatal(state)
	}
	files, e := os.ReadDir(j.Cwd)
	check(t, e)
	if len(files) != 0 {
		t.Fatal("launch files left behind")
	}
}

func TestDesktopClaim(t *testing.T) {
	for _, expired := range []bool{true, false} {
		dir := t.TempDir()
		until := time.Now().Add(time.Minute)
		if expired {
			until = time.Now().Add(-time.Minute)
		}
		request := launchRequest{Program: filepath.Join(dir, "missing"), Cwd: dir, Until: until}
		check(t, atomic(filepath.Join(dir, "pending"), []byte(asJSON(t, request))))
		check(t, desktopLaunch(dir))
		result, e := os.ReadFile(filepath.Join(dir, "result"))
		check(t, e)
		if len(result) == 0 || (string(result) == "Launch request expired") != expired {
			t.Fatalf("unexpected result %q", result)
		}
		if desktopLaunch(dir) == nil {
			t.Fatal("second launch accepted")
		}
	}
}
