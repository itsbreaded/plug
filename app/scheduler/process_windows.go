package main

import (
	"fmt"
	"golang.org/x/sys/windows"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

func hideConsole(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: windows.CREATE_NO_WINDOW}
}

func detachConsole() { windows.NewLazySystemDLL("kernel32.dll").NewProc("FreeConsole").Call() }

func executable(p string) (string, error) {
	file, e := exec.LookPath(p)
	if e != nil {
		return "", e
	}
	if strings.EqualFold(filepath.Ext(file), ".cmd") || strings.EqualFold(filepath.Ext(file), ".bat") {
		if p == "pi" && strings.EqualFold(filepath.Base(file), "pi.cmd") {
			for _, pkg := range []string{"@earendil-works", "@mariozechner"} {
				for _, entry := range []string{"bundle/cli.js", "cli.js"} {
					path := filepath.Join(filepath.Dir(file), "node_modules", pkg, "pi-coding-agent", "dist", entry)
					if info, err := os.Stat(path); err == nil && info.Mode().IsRegular() {
						if _, err := exec.LookPath("node"); err != nil {
							return "", err
						}
						return path, nil
					}
				}
			}
		}
		if p == "codex" {
			vendor := filepath.Join(filepath.Dir(file), "node_modules", "@openai", "codex", "node_modules", "@openai", "codex-win32-x64", "vendor")
			for _, folder := range []string{"bin", "codex"} {
				path := filepath.Join(vendor, "x86_64-pc-windows-msvc", folder, "codex.exe")
				if info, err := os.Stat(path); err == nil && !info.IsDir() {
					return path, nil
				}
			}
		}
		return "", fmt.Errorf("use an executable or an explicit interpreter for %s", file)
	}
	return file, nil
}
func runProcess(cmd *exec.Cmd, allowGUI bool) error {
	job, e := windows.CreateJobObject(nil, nil)
	if e != nil {
		return e
	}
	defer windows.CloseHandle(job)
	var limits windows.JOBOBJECT_EXTENDED_LIMIT_INFORMATION
	limits.BasicLimitInformation.LimitFlags = windows.JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
	if _, e = windows.SetInformationJobObject(job, windows.JobObjectExtendedLimitInformation, uintptr(unsafe.Pointer(&limits)), uint32(unsafe.Sizeof(limits))); e != nil {
		return e
	}
	// CREATE_NO_WINDOW affects console programs only. Preserve visible
	// GUI launches for explicit Desktop commands and scripts. AI sessions
	// only need desktop credentials, so request a hidden window there too.
	hideConsole(cmd)
	cmd.SysProcAttr.HideWindow = !allowGUI
	cmd.SysProcAttr.CreationFlags |= windows.CREATE_SUSPENDED
	cmd.WaitDelay = 2 * time.Second
	cmd.Cancel = func() error { return windows.TerminateJobObject(job, 1) }
	if e = cmd.Start(); e != nil {
		return e
	}
	proc, e := windows.OpenProcess(windows.PROCESS_SET_QUOTA|windows.PROCESS_TERMINATE|windows.PROCESS_SUSPEND_RESUME, false, uint32(cmd.Process.Pid))
	if e == nil {
		defer windows.CloseHandle(proc)
		if e = windows.AssignProcessToJobObject(job, proc); e == nil {
			resume := windows.NewLazySystemDLL("ntdll.dll").NewProc("NtResumeProcess")
			if status, _, _ := resume.Call(uintptr(proc)); status != 0 {
				e = fmt.Errorf("resume process: %x", status)
			}
		}
	}
	if e != nil {
		cmd.Process.Kill()
		cmd.Wait()
		return e
	}
	return cmd.Wait()
}
func signalStop() os.Signal { return os.Interrupt }

// A running image cannot be unlinked on Windows. Queue only this verified
// staging copy for removal at reboot, and prune old copies on later calls.
func retireStage(root string) {
	dir := filepath.Join(root, "bin")
	self, err := os.Executable()
	if err != nil {
		return
	}
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		name := entry.Name()
		if entry.IsDir() || len(name) != 42 || !strings.HasPrefix(name, "stage-") || !strings.HasSuffix(name, ".exe") {
			continue
		}
		path := filepath.Join(dir, name)
		if strings.EqualFold(path, self) {
			if p, e := windows.UTF16PtrFromString(path); e == nil {
				_ = windows.MoveFileEx(p, nil, windows.MOVEFILE_DELAY_UNTIL_REBOOT)
			}
		} else if info, e := entry.Info(); e == nil && time.Since(info.ModTime()) > 10*time.Minute {
			os.Remove(path)
		}
	}
}

var (
	interruptTime = windows.NewLazySystemDLL("kernelbase.dll").NewProc("QueryInterruptTimePrecise")
	awakeTime     = windows.NewLazySystemDLL("kernelbase.dll").NewProc("QueryUnbiasedInterruptTimePrecise")
)

func uptime(includeSleep bool) (time.Duration, bool) {
	proc := awakeTime
	if includeSleep {
		proc = interruptTime
	}
	if proc.Find() != nil {
		return 0, false
	}
	var ticks uint64
	proc.Call(uintptr(unsafe.Pointer(&ticks)))
	return time.Duration(ticks) * 100 * time.Nanosecond, true
}
