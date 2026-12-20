package main

import (
	"os"
	"os/exec"
	"syscall"
	"time"
)

func executable(p string) (string, error) { return exec.LookPath(p) }
func runProcess(cmd *exec.Cmd) error {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true, Pdeathsig: syscall.SIGKILL}
	cmd.WaitDelay = 2 * time.Second
	cmd.Cancel = func() error {
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
	return cmd.Run()
}
func signalStop() os.Signal { return syscall.SIGTERM }
func retireStage(string)    {}
