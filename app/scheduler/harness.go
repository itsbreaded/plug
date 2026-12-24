package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

// The worker resolves installed commands on the target machine. Keep the
// original harnesses list for older panels and expose capabilities alongside it.
type harnessSpec struct {
	name        string
	Label       string `json:"label"`
	Interactive bool   `json:"interactive"`
	ToolOptions bool   `json:"toolOptions"`
	resumeFlag  string
	stream      bool
}

var harnessCatalog = []harnessSpec{
	{name: "codex", Label: "Codex", Interactive: true},
	{name: "claude", Label: "Claude Code", Interactive: true, ToolOptions: true, resumeFlag: "--resume"},
	{name: "pi", Label: "Pi", stream: true, resumeFlag: "--session"},
	{name: "omp", Label: "OMP", stream: true, resumeFlag: "--resume"},
}

var harnesses = func() map[string]harnessSpec {
	index := make(map[string]harnessSpec)
	for _, h := range harnessCatalog {
		index[h.name] = h
	}
	return index
}()

func (h harnessSpec) supports(mode string) bool {
	return h.name != "" && (mode == "" || mode == "batch" || mode == "continuing" || (mode == "interactive" && h.Interactive))
}

func (h harnessSpec) resume(id string) []string {
	if id == "" {
		return nil
	}
	if h.name == "codex" {
		return []string{"--no-daemon", "resume", id}
	}
	return []string{h.resumeFlag, id}
}

// Windows npm installs Pi as a batch shim. Invoke Node directly so prompts
// and paths never pass through cmd.exe, including when reopening History.
func harnessCommand(program string, args []string) (string, []string, error) {
	if filepath.Ext(program) == ".js" {
		node, err := exec.LookPath("node")
		return node, append([]string{program}, args...), err
	}
	return program, args, nil
}

func (s Store) harnessArgs(j Job, id string) (args []string, final string, err error) {
	a := j.Action
	if a.Program == "codex" {
		final = s.path(".reply-" + j.ID)
		if err = os.Remove(final); err != nil && !os.IsNotExist(err) {
			return nil, "", err
		}
		args = []string{"exec"}
		if id != "" {
			args = append(args, "resume", id)
		}
	} else {
		if harnesses[a.Program].stream {
			args = []string{"-p", "--mode", "json"}
		} else {
			args = []string{"-p", "--output-format", "json"}
		}
		args = append(args, harnesses[a.Program].resume(id)...)
	}
	if a.Model != "" {
		args = append(args, "--model", a.Model)
	}
	if a.MaxTurns > 0 {
		args = append(args, "--max-turns", fmt.Sprint(a.MaxTurns))
	}
	if len(a.AllowedTools) > 0 {
		args = append(args, "--allowedTools", strings.Join(a.AllowedTools, ","))
	}
	if final != "" {
		args = append(args, "--json", "--output-last-message", final, "-")
	}
	return args, final, nil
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

// Keep the event format and capture policy out of the job lifecycle.
type sessionCapture struct {
	events bytes.Buffer
	stream sessionStream
	bounded
}

func (c *sessionCapture) writer(h harnessSpec, log io.Writer) io.Writer {
	if h.stream {
		return &c.stream
	}
	c.bounded.f = &c.events
	if h.name == "codex" {
		return io.MultiWriter(&c.bounded, log)
	}
	return &c.bounded
}

func (c *sessionCapture) result(h harnessSpec) (string, string, error) {
	if h.stream {
		return c.stream.result()
	}
	return conversationResult(h.name, c.events.Bytes())
}

// Pi and OMP emit a session header followed by JSON lines. Updates can
// repeat the entire transcript, so retain only the final assistant message.
type sessionStream struct {
	line               []byte
	skip               bool
	id, reply, problem string
	ended              bool
}

func (s *sessionStream) Write(p []byte) (int, error) {
	n := len(p)
	for len(p) > 0 {
		part, rest, end := bytes.Cut(p, []byte{10})
		// Cap each line independently. A stream of large incremental updates
		// must not crowd out the final reply.
		const limit = 4 << 20
		if !s.skip {
			space := limit - len(s.line)
			s.line = append(s.line, part[:min(space, len(part))]...)
			s.skip = len(part) > space
		}
		if end {
			if s.skip {
				switch {
				case bytes.HasPrefix(s.line, []byte("{\"type\":\"message_update\"")):
				case bytes.HasPrefix(s.line, []byte("{\"type\":\"agent_end\"")):
					// The body repeats all messages already processed.
					s.ended = true
				default:
					s.problem = "Session event exceeds 4 MiB"
				}
			} else {
				s.event(s.line)
			}
			s.skip = false
			s.line = s.line[:0]
		}
		p = rest
	}
	return n, nil
}

func (s *sessionStream) event(line []byte) {
	var ev struct {
		Type, ID string
		Aborted  bool
		Message  struct {
			Role, StopReason, ErrorMessage string
			Content                        json.RawMessage
		}
	}
	if len(bytes.TrimSpace(line)) == 0 {
		return
	}
	if s.id != "" && bytes.HasPrefix(line, []byte(`{"type":"message_update"`)) {
		return
	}
	if json.Unmarshal(line, &ev) != nil || (s.id == "" && ev.Type != "session") {
		s.problem = "Invalid session stream"
		return
	}
	switch ev.Type {
	case "session":
		if s.id != "" || !sessionPattern.MatchString(ev.ID) {
			s.problem = "Invalid session ID"
			return
		}
		s.id = ev.ID
	case "message_end":
		if ev.Message.Role != "assistant" {
			return
		}
		s.ended = false
		s.reply = ""
		if ev.Message.StopReason == "error" || ev.Message.StopReason == "aborted" {
			s.problem = fmt.Sprintf("Assistant %s: %.512s", ev.Message.StopReason, ev.Message.ErrorMessage)
			return
		}
		var b strings.Builder
		var content []struct{ Type, Text string }
		if json.Unmarshal(ev.Message.Content, &content) != nil {
			s.problem = "Invalid assistant message"
			return
		}
		for _, block := range content {
			if block.Type == "text" {
				b.WriteString(block.Text)
			}
		}
		s.reply = b.String()
	case "agent_end":
		s.ended = true
	case "agent_settled":
		if ev.Aborted {
			s.problem = "Assistant aborted"
		}
	}
}

func (s *sessionStream) result() (string, string, error) {
	if len(s.line) > 0 && !s.skip {
		s.event(s.line)
	}
	if s.problem != "" {
		return "", "", fmt.Errorf("%s", s.problem)
	}
	if s.skip || !s.ended || s.id == "" || s.reply == "" {
		return "", "", fmt.Errorf("Missing final assistant message")
	}
	return s.id, s.reply, nil
}
