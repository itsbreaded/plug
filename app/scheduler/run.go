package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"sync"
	"time"
)

type bounded struct {
	sync.Mutex
	f         io.Writer
	n         int
	truncated bool
}

func (b *bounded) Write(p []byte) (int, error) {
	b.Lock()
	defer b.Unlock()
	n := min(len(p), (4<<20)-b.n)
	if n < len(p) {
		b.truncated = true
	}
	if n > 0 {
		m, e := b.f.Write(p[:n])
		b.n += m
		if e != nil {
			return m, e
		}
	}
	return len(p), nil
}
func (s Store) execute(t task) Record {
	r := t.run
	j := t.job
	a := j.Action
	fail := func(e error) Record { r.finish("failed", e.Error()); return r }
	program, prompt, e := j.prepare(s.root)
	if e != nil {
		return fail(e)
	}
	if prompt != "" {
		r.PromptDigest = digest([]byte(prompt))
	}
	log, e := os.OpenFile(s.path("logs", r.ID+".log"), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if e != nil {
		return fail(e)
	}
	defer log.Close()
	if a.Mode == "interactive" {
		return s.interactive(t, r, program, prompt, log)
	}
	args := a.Args
	final := s.path("logs", r.ID+".result")
	switch a.Type {
	case "script":
		args = append([]string{resolve(s.root, a.File)}, args...)
	case "harness":
		if a.Program == "codex" {
			args = []string{"exec", "--output-last-message", final, "-"}
		} else {
			args = []string{"-p", "--output-format", "text"}
		}
	}
	if a.Mode == "desktop" {
		state, reason := s.desktop(t.ctx, program, args, j.Cwd)
		r.finish(state, reason)
		return r
	}
	cmd := exec.CommandContext(t.ctx, program, args...)
	cmd.Dir = j.Cwd
	if prompt != "" {
		cmd.Stdin = strings.NewReader(prompt)
	}
	output := &bounded{f: log}
	cmd.Stdout = output
	cmd.Stderr = output
	var reply *os.File
	if a.Program == "claude" && a.Type == "harness" {
		reply, e = os.OpenFile(final, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
		if e != nil {
			return fail(e)
		}
		output.f = io.MultiWriter(log, reply)
		cmd.Stdout = output
		cmd.Stderr = &bounded{f: log}
	}
	e = runProcess(cmd)
	if reply != nil {
		closeErr := reply.Close()
		if e == nil {
			e = closeErr
		}
	}
	r.Truncated = output.truncated
	if cmd.ProcessState != nil {
		code := cmd.ProcessState.ExitCode()
		r.Code = &code
	}
	if t.ctx.Err() != nil {
		if t.ctx.Err() == context.DeadlineExceeded {
			r.finish("timed out", "Time limit exceeded")
		} else {
			r.finish("canceled", "Interrupted")
		}
	} else if e != nil {
		return fail(e)
	} else if a.Type == "harness" {
		if info, e := os.Stat(final); e != nil || info.Size() == 0 {
			r.finish("unknown", "No final reply from harness")
		} else {
			r.finish("succeeded", "")
		}
	} else {
		r.finish("succeeded", "")
	}
	return r
}

func hcJSON(v any, args ...string) error {
	ctx, done := context.WithTimeout(context.Background(), 10*time.Second)
	defer done()
	cmd := exec.CommandContext(ctx, "hc", args...)
	out, e := cmd.Output()
	if e != nil {
		return fmt.Errorf("hc %s: %w", args[0], e)
	}
	return json.Unmarshal(out, v)
}
func coreID() string {
	var status struct{ Core struct{ ID string } }
	if hcJSON(&status, "server", "status", "--json") != nil {
		return ""
	}
	return status.Core.ID
}
func (s Store) interactive(t task, r Record, program, prompt string, log *os.File) Record {
	var installation string
	e := s.transaction(func(st *State) (bool, error) { installation = st.Installation; return false, nil })
	r.Core = coreID()
	if e != nil || r.Core == "" {
		r.finish("failed", "Cannot reach herdr-core under the worker account")
		return r
	}
	var launch struct{ Address string }
	e = hcJSON(&launch, "run", "--json", "--bg", "--no-parent", "--no-notify", "--cwd", t.job.Cwd,
		"--label", "scheduler.run="+r.ID, "--label", "scheduler.installation="+installation, "--label", "scheduler.job="+r.Job, "--", program, "--", prompt)
	if e != nil || launch.Address == "" {
		r.finish("unknown", "No launch confirmation. Inspect Herdr before retrying.")
		return r
	}
	r.Terminal = launch.Address
	last := ""
	stop := false
	for {
		var term struct {
			State  string
			Labels map[string]string
			Code   *int `json:"exit_code"`
			Status any
		}
		if coreID() != r.Core || hcJSON(&term, "get", "--json", r.Terminal) != nil || term.Labels["scheduler.run"] != r.ID || term.Labels["scheduler.installation"] != installation {
			r.finish("unknown", "Lost verified terminal identity")
			return r
		}
		if term.State == "finished" {
			ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
			preview := exec.CommandContext(ctx, "hc", "read", "--lines", "100", r.Terminal)
			out, err := preview.Output()
			done()
			if err == nil && coreID() == r.Core {
				log.Write(out[:min(len(out), 4<<20)])
				r.Truncated = len(out) > 4<<20
			}
			r.Code = term.Code
			if stop {
				if t.ctx.Err() == context.DeadlineExceeded {
					r.finish("timed out", "Interactive session stopped")
				} else {
					r.finish("canceled", "Interactive session stopped")
				}
			} else if r.Code == nil {
				r.finish("unknown", "Exit not reported")
			} else if *r.Code != 0 {
				r.finish("failed", "Harness exited with error")
			} else {
				r.finish("succeeded", "Harness exited normally. Check the session for task outcome.")
			}
			return r
		}
		state := fmt.Sprint(term.Status)
		if last != state {
			fmt.Fprintln(log, time.Now().UTC(), state)
			last = state
			r.State = "running"
			if strings.Contains(state, "blocked") || strings.Contains(state, "idle") {
				r.State = "waiting for input"
			}
			if e = s.transaction(func(st *State) (bool, error) {
				if p := st.find(r.ID); p != nil {
					p.State = r.State
					p.Terminal = r.Terminal
					p.Core = r.Core
					p.PromptDigest = r.PromptDigest
					return true, nil
				}
				return false, nil
			}); e != nil {
				r.finish("unknown", e.Error())
				return r
			}
		}
		if stop {
			r.finish("unknown", "Terminal still running after interrupt. Inspect in Herdr.")
			return r
		}
		select {
		case <-t.ctx.Done():
			// Status can change between polls. Never interrupt a replacement.
			term.Labels = nil
			if coreID() != r.Core || hcJSON(&term, "get", "--json", r.Terminal) != nil || term.Labels["scheduler.run"] != r.ID || term.Labels["scheduler.installation"] != installation {
				r.finish("unknown", "Terminal identity changed before cancel")
				return r
			}
			stop = true
			var result any
			_ = hcJSON(&result, "interrupt", "--json", r.Terminal)
			time.Sleep(2 * time.Second)
		case <-time.After(2 * time.Second):
		}
	}
}
