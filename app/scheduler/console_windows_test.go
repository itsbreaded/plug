package main

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"

	"golang.org/x/sys/windows"
)

func consoleVisible() bool {
	window, _, _ := windows.NewLazySystemDLL("kernel32.dll").NewProc("GetConsoleWindow").Call()
	visible, _, _ := windows.NewLazySystemDLL("user32.dll").NewProc("IsWindowVisible").Call(window)
	return visible != 0
}

// The transient Windows task starts this test executable. Check the host
// before running any job code, then use the regular desktop entry point.
func init() {
	if len(os.Args) == 3 && os.Args[1] == "desktop-launch" {
		if consoleVisible() || desktopLaunch(os.Args[2]) != nil {
			os.Exit(1)
		}
		os.Exit(0)
	}
	if len(os.Args) == 2 && os.Args[1] == "check-console" {
		for i := 0; i < 20; i++ {
			if consoleVisible() {
				os.Exit(2)
			}
			time.Sleep(10 * time.Millisecond)
		}
		os.Exit(0)
	}
}

func TestQuietCommands(t *testing.T) {
	exe, err := os.Executable()
	check(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	check(t, internalCommand(ctx, exe, "check-console").Run())
	for _, allowGUI := range []bool{true, false} {
		check(t, runProcess(exec.CommandContext(ctx, exe, "check-console"), allowGUI))
	}
}

func TestQuietDesktopTask(t *testing.T) {
	if os.Getenv("PLUG_SCHEDULER_TEST_CORE") == "" {
		t.Skip("run in the isolated Scheduler suite")
	}
	s := Store{filepath.Join(t.TempDir(), "Task with spaces & Unicode café")}
	check(t, s.init())
	j := testJob(t, s.root)
	j.Action.Mode = "desktop"
	j.Action.Args = []string{"check-console"}
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	result := s.execute(task{ctx: ctx, job: j, run: Record{ID: token(), Job: j.ID, Mode: "desktop", Trigger: "manual"}})
	if result.State != "succeeded" || result.Code == nil || *result.Code != 0 {
		t.Fatalf("expected a hidden task and child, got %+v", result)
	}
}
