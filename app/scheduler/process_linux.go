package main

import (
	"os"
	"os/exec"
	"syscall"
	"time"

	"golang.org/x/sys/unix"
)

func hideConsole(*exec.Cmd) {}
func detachConsole()        {}

func executable(p string) (string, error) { return exec.LookPath(p) }
func runProcess(cmd *exec.Cmd, _ bool) error {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	cmd.WaitDelay = 2 * time.Second
	cmd.Cancel = func() error {
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
	return cmd.Run()
}
func signalStop() os.Signal                      { return syscall.SIGTERM }
func retireStage(string)                         {}
func panelService(s Store, q Request) (M, error) { return s.dispatch(q, true) }
func localService(Store, []string) (M, error)    { return nil, syscall.ENOSYS }

func uptime(includeSleep bool) (time.Duration, bool) {
	clock := int32(unix.CLOCK_MONOTONIC)
	if includeSleep {
		clock = unix.CLOCK_BOOTTIME
	}
	var ts unix.Timespec
	err := unix.ClockGettime(clock, &ts)
	return time.Duration(ts.Nano()), err == nil
}
