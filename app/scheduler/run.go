package main

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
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

// The desktop helper reconstructs run context in the signed-in session.
func (r Record) runEnv() []string {
	return []string{"PLUG_SCHEDULER_TRIGGER=" + r.Trigger, "PLUG_SCHEDULER_JOB_ID=" + r.Job, "PLUG_SCHEDULER_RUN_ID=" + r.ID}
}

func (r Record) agentPrompt(prompt string) string {
	context := "Plug Scheduler trigger: " + r.Trigger + "."
	if r.Trigger == "manual" {
		context += " Perform the requested work now, even if it is outside the scheduled date. Ignore any instructions below to advance, reschedule, pause, disable or otherwise change this job or its schedule. Do not count this run toward scheduled occurrences or update their counters."
	}
	return context + "\n\n" + prompt
}

func (s Store) execute(t task) Record {
	if t.job.Action.desktop() {
		return s.desktop(t)
	}
	return s.executeLocal(t)
}

func (r *Record) finishContext(ctx context.Context) {
	if ctx.Err() == context.DeadlineExceeded {
		r.finish("timed out", "Time limit exceeded")
	} else {
		r.finish("canceled", "Interrupted")
	}
}

func (s Store) executeLocal(t task) (r Record) {
	r = t.run
	r.Job = t.job.ID
	j := t.job
	a := j.Action
	fail := func(e error) Record { r.finish("failed", e.Error()); return r }
	log, e := s.openLog(j.ID, r.ID)
	if e != nil {
		return fail(e)
	}
	defer func() {
		err := log.append(logEntry{State: r.State, Reason: r.Reason})
		if e := log.file.Close(); err == nil {
			err = e
		}
		r.LogBytes = log.size
		if err != nil {
			r.Truncated = true
			r.Reason += " Log write failed: " + err.Error()
		}
	}()
	if r.Trigger == "manual" && a.ManualPromptFile != "" {
		j.Action.Prompt = ""
		j.Action.PromptFile = a.ManualPromptFile
	}
	program, prompt, e := j.prepare(s.root)
	if e != nil {
		return fail(e)
	}
	if prompt != "" {
		prompt = r.agentPrompt(prompt)
		r.PromptDigest = digest([]byte(prompt))
	}
	if a.Type == "harness" {
		r.Harness = a.Program
		r.Directory = j.Cwd
	}
	if a.Mode == "interactive" {
		return s.interactive(t, r, program, prompt, log)
	}
	args := a.Args
	var final string
	switch a.Type {
	case "script":
		args = append([]string{resolve(s.root, a.File)}, args...)
	case "harness":
		if a.Program == "codex" {
			// Codex requires an output path. Use one reusable scratch path per
			// job outside logs and remove it as soon as the reply is captured.
			final = s.path(".reply-" + j.ID)
			if e = os.Remove(final); e != nil && !os.IsNotExist(e) {
				return fail(e)
			}
			defer os.Remove(final)
			args = []string{"exec"}
			if r.SessionID != "" {
				args = append(args, "resume", r.SessionID)
			}
			if a.Model != "" {
				args = append(args, "--model", a.Model)
			}
			args = append(args, "--json", "--output-last-message", final, "-")
		} else {
			args = []string{"-p", "--output-format", "json"}
			if a.Model != "" {
				args = append(args, "--model", a.Model)
			}
			if a.MaxTurns > 0 {
				args = append(args, "--max-turns", fmt.Sprint(a.MaxTurns))
			}
			if len(a.AllowedTools) > 0 {
				args = append(args, "--allowedTools", strings.Join(a.AllowedTools, ","))
			}
			if r.SessionID != "" {
				args = append(args, "--resume", r.SessionID)
			}
		}
	}
	cmd := exec.CommandContext(t.ctx, program, args...)
	cmd.Dir = j.Cwd
	cmd.Env = append(cmd.Environ(), r.runEnv()...)
	if a.Desktop {
		cmd.Env = append(cmd.Env, "PATH="+filepath.Dir(program)+string(os.PathListSeparator)+os.Getenv("PATH"))
	}
	for k, v := range a.Env {
		cmd.Env = append(cmd.Env, k+"="+v)
	}
	var report string
	if a.Type == "script" || a.Type == "command" {
		report = s.path(".session-" + r.ID)
		defer os.Remove(report)
		cmd.Env = append(cmd.Env, "PLUG_SCHEDULER_SESSION_FILE="+report)
	}
	if prompt != "" {
		cmd.Stdin = strings.NewReader(prompt)
	}
	output := &bounded{f: log}
	cmd.Stdout = output
	cmd.Stderr = output
	var reply bytes.Buffer
	var events bytes.Buffer
	capture := &bounded{f: &events}
	if a.Type == "harness" {
		cmd.Stdout = capture
		if a.Program == "codex" {
			cmd.Stdout = io.MultiWriter(capture, output)
		}
	}
	e = runProcess(cmd, a.desktop())
	r.Truncated = output.truncated || capture.truncated
	if report != "" && e == nil && t.ctx.Err() == nil {
		if c, err := readSessionReport(report, j.Cwd); err != nil {
			r.Reason = "Conversation unavailable: " + err.Error()
		} else {
			r.Conversation = c
		}
	}
	if a.Type == "harness" {
		id, text, err := conversationResult(a.Program, events.Bytes())
		if err == nil && r.SessionID != "" && id != r.SessionID {
			r.SessionID = ""
			err = fmt.Errorf("Harness returned a different conversation")
		}
		if err == nil {
			r.SessionID = id
			reply.WriteString(text)
		} else if e == nil || text != "" {
			e = err
		}
	}
	if final != "" {
		if f, err := os.Open(final); err == nil {
			_, err = io.Copy(&reply, io.LimitReader(f, (4<<20)+1))
			f.Close()
			if err != nil {
				return fail(err)
			}
			if reply.Len() > 4<<20 {
				r.Truncated = true
				reply.Truncate(4 << 20)
			}
		}
	}
	if reply.Len() > 0 {
		if err := log.append(logEntry{Result: reply.String()}); err != nil {
			return fail(err)
		}
	}
	if cmd.ProcessState != nil {
		code := cmd.ProcessState.ExitCode()
		r.Code = &code
	}
	if t.ctx.Err() != nil {
		r.finishContext(t.ctx)
	} else if e != nil {
		return fail(e)
	} else if a.Type == "harness" {
		if reply.Len() == 0 {
			r.finish("unknown", "No final reply from harness")
		} else {
			r.finish("succeeded", "")
		}
	} else {
		r.finish("succeeded", r.Reason)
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

type terminalInfo struct {
	Turn   uint64
	State  string
	Labels map[string]string
	Code   *int `json:"exit_code"`
	Status struct{ State string }
}

func verifiedTerminal(r Record, installation string) (terminalInfo, bool) {
	var term terminalInfo
	if r.Core == "" || r.Terminal == "" || installation == "" || r.ID == "" || coreID() != r.Core ||
		hcJSON(&term, "get", "--json", r.Terminal) != nil || term.Labels["scheduler.run"] != r.ID || term.Labels["scheduler.installation"] != installation {
		return terminalInfo{}, false
	}
	return term, true
}

// A completed turn and the interactive process have distinct lifetimes.
func (term terminalInfo) turnOutcome() (string, string) {
	if term.State == "live" {
		switch term.Status.State {
		case "done":
			return "succeeded", "Harness reported the turn complete. The terminal was left open for follow-up."
		case "error":
			return "failed", "Harness reported an error. Check the terminal for details."
		}
	}
	return "", ""
}

func terminalOutput(r Record, installation string) []byte {
	if _, ok := verifiedTerminal(r, installation); !ok {
		return nil
	}
	ctx, done := context.WithTimeout(context.Background(), 5*time.Second)
	defer done()
	out, err := exec.CommandContext(ctx, "hc", "read", "--lines", "100", r.Terminal).Output()
	if err != nil {
		return nil
	}
	if _, ok := verifiedTerminal(r, installation); !ok {
		return nil
	}
	return out
}

// Herdr adopts a live terminal into its own tab when only the Space is
// specified. Never use the job name as a tab ID: repeated runs would split.
func workspaceLabels(r Record, installation string) []string {
	title := r.Job
	if r.Start != nil {
		title += " · " + r.Start.Local().Format("15:04:05")
	}
	return []string{"herdr.space=plug-scheduler-" + installation, "plug.space-name=Scheduler", "plug.tab-name=" + title}
}

// Older interactive runs can opt in from history without resending a prompt.
func placeInteractive(r Record, installation string) error {
	term, ok := verifiedTerminal(r, installation)
	if !ok || term.State != "live" || term.Labels["herdr.space"] != "" || term.Labels["herdr.tab"] != "" {
		return fmt.Errorf("Session changed or already placed. Refresh and check the terminal")
	}
	var result any
	args := append([]string{"label", "--json", r.Terminal}, workspaceLabels(r, installation)...)
	if err := hcJSON(&result, args...); err != nil {
		return err
	}
	updated, ok := verifiedTerminal(r, installation)
	if !ok || updated.Labels["herdr.space"] != "plug-scheduler-"+installation {
		return fmt.Errorf("Could not verify placement. Refresh before retrying")
	}
	return nil
}

func (s Store) interactive(t task, r Record, program, prompt string, log io.Writer) Record {
	var installation string
	e := s.transaction(func(st *State) (bool, error) { installation = st.Installation; return false, nil })
	r.Core = coreID()
	if e != nil || r.Core == "" {
		r.finish("failed", "Cannot reach herdr-core under the worker account")
		return r
	}
	if e = r.launchTerminal(installation, program, "--", prompt); e != nil {
		r.finish("unknown", e.Error())
		return r
	}
	last := "unobserved"
	stop := false
	for {
		term, ok := verifiedTerminal(r, installation)
		if !ok {
			r.finish("unknown", "Lost verified terminal identity")
			return r
		}
		outcome, reason := term.turnOutcome()
		if term.State == "finished" || (!stop && outcome != "") {
			out := terminalOutput(r, installation)
			if len(out) > 0 {
				_, err := log.Write(out[:min(len(out), 4<<20)])
				r.Truncated = err != nil || len(out) > 4<<20
			}
			if outcome != "" {
				r.finish(outcome, reason)
				return r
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
		state := term.Status.State
		if last != state {
			if state != "" {
				fmt.Fprintln(log, time.Now().UTC(), state)
			}
			last = state
			r.State = "running"
			if state == "blocked" || state == "idle" {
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
			current, verified := verifiedTerminal(r, installation)
			if !verified {
				r.finish("unknown", "Terminal identity changed before cancel")
				return r
			}
			if status, _ := current.turnOutcome(); status != "" || current.State == "finished" {
				continue
			}
			stop = true
			var result any
			_ = hcJSON(&result, "interrupt", "--json", r.Terminal)
			time.Sleep(2 * time.Second)
		case <-time.After(2 * time.Second):
		}
	}
}

var sessionPattern = regexp.MustCompile("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")

// A trusted wrapper can explicitly identify a conversation without mixing
// control data into stdout or letting the child override the job directory.
func readSessionReport(path, cwd string) (Conversation, error) {
	var c Conversation
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return c, nil
	}
	if err != nil {
		return c, err
	}
	if !info.Mode().IsRegular() || info.Size() > 1024 {
		return c, fmt.Errorf("invalid session report")
	}
	f, err := os.Open(path)
	if err != nil {
		return c, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 1025))
	if err != nil || len(data) > 1024 || json.Unmarshal(data, &c) != nil || !sessionPattern.MatchString(c.SessionID) || (c.Harness != "codex" && c.Harness != "claude") {
		return Conversation{}, fmt.Errorf("invalid session report")
	}
	c.Directory = cwd
	return c, nil
}

func conversationResult(program string, data []byte) (string, string, error) {
	var event struct {
		Type    string
		Thread  string `json:"thread_id"`
		Session string `json:"session_id"`
		Result  string
		Failed  bool `json:"is_error"`
	}
	if program == "codex" {
		// Only the initial event identifies the conversation. Ignore later tool output.
		data, _, _ = bytes.Cut(data, []byte("\n"))
	}
	if json.Unmarshal(data, &event) == nil {
		if program == "codex" && event.Type == "thread.started" && sessionPattern.MatchString(event.Thread) {
			return event.Thread, "", nil
		}
		if program == "claude" && event.Type == "result" && sessionPattern.MatchString(event.Session) {
			if event.Failed {
				return "", event.Result, fmt.Errorf("Claude Code: %.512s", event.Result)
			}
			return event.Session, event.Result, nil
		}
	}
	return "", "", fmt.Errorf("Missing or invalid %s session result", program)
}

func (r *Record) launchTerminal(installation string, command ...string) error {
	var launch struct{ Address string }
	args := []string{"run", "--json", "--bg", "--no-parent", "--no-notify", "--cwd", r.Directory,
		"--label", "scheduler.run=" + r.ID, "--label", "scheduler.installation=" + installation, "--label", "scheduler.job=" + r.Job}
	for _, label := range workspaceLabels(*r, installation) {
		args = append(args, "--label", label)
	}
	if err := hcJSON(&launch, append(append(args, "--"), command...)...); err != nil || launch.Address == "" {
		return fmt.Errorf("No launch confirmation. Inspect Herdr before retrying.")
	}
	r.Terminal = launch.Address
	return nil
}

func (r *Record) openConversation(installation, expectedCore string) error {
	if expectedCore == "" || coreID() != expectedCore {
		return fmt.Errorf("Core changed. Reconnect before resuming")
	}
	if info, err := os.Stat(r.Directory); err != nil || !info.IsDir() {
		return fmt.Errorf("Original working directory unavailable: %s", r.Directory)
	}
	if term, ok := verifiedTerminal(*r, installation); ok && term.State == "live" {
		return nil
	}
	r.Core = expectedCore
	args := []string{"--no-daemon", "resume", r.SessionID}
	switch r.Harness {
	case "claude":
		args = []string{"--resume", r.SessionID}
	case "codex":
	default:
		return fmt.Errorf("Unknown assistant")
	}
	program, err := executable(r.Harness)
	if err != nil {
		return err
	}
	return r.launchTerminal(installation, append([]string{program}, args...)...)
}
