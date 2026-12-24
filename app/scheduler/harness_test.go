package main

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

// Only the disposable copies of this test executable act as harness fixtures.
func TestMain(m *testing.M) {
	name := strings.TrimSuffix(filepath.Base(os.Args[0]), ".exe")
	if _, ok := harnesses[name]; !ok {
		os.Exit(m.Run())
	}
	if len(os.Args) == 3 && os.Args[1] == "--" {
		fmt.Print("\033]7501;state=blocked\007")
		if err := os.WriteFile("interactive.txt", []byte(os.Args[2]), 0600); err != nil {
			os.Exit(2)
		}
		time.Sleep(3 * time.Second)
		os.Exit(0)
	}
	prompt, e := io.ReadAll(os.Stdin)
	if e != nil {
		os.Exit(3)
	}
	args := os.Args[1:]
	if os.Getenv("FIXTURE_AGENT") == "manual" {
		if strings.Join(args, " ") != "-p --output-format json --model sonnet --max-turns 40 --allowedTools Bash,Read" || !strings.HasSuffix(string(prompt), "manual only") {
			os.Exit(11)
		}
		args = args[:3]
	}
	const id = "12345678-abcd-4321-abcd-123456789012"
	if name == "pi" || name == "omp" {
		flag := map[string]string{"pi": "--session", "omp": "--resume"}[name]
		if len(args) == 5 && args[3] == flag && args[4] == id {
			prompt = append([]byte("continued:"), prompt...)
			args = args[:3]
		}
		if strings.Join(args, " ") != "-p --mode json" {
			os.Exit(7)
		}
		enc := json.NewEncoder(os.Stdout)
		enc.Encode(M{"type": "session", "id": id})
		enc.Encode(M{"type": "message_end", "message": M{"role": "assistant", "content": []M{{"type": "text", "text": string(prompt)}}}})
		enc.Encode(M{"type": "agent_end"})
	} else if name == "codex" {
		if len(args) == 7 && args[1] == "resume" && args[2] == id {
			prompt = append([]byte("continued:"), prompt...)
			args = append(args[:1], args[3:]...)
		}
		if len(args) != 5 || args[0] != "exec" || args[1] != "--json" || args[2] != "--output-last-message" || args[4] != "-" {
			os.Exit(4)
		}
		json.NewEncoder(os.Stdout).Encode(M{"type": "thread.started", "thread_id": id})
		if e = os.WriteFile(args[3], prompt, 0600); e != nil {
			os.Exit(5)
		}
	} else {
		if len(args) == 5 && args[3] == "--resume" && args[4] == id {
			prompt = append([]byte("continued:"), prompt...)
			args = args[:3]
		}
		if strings.Join(args, " ") != "-p --output-format json" {
			os.Exit(6)
		}
		json.NewEncoder(os.Stdout).Encode(M{"type": "result", "session_id": id, "result": string(prompt)})
	}
	os.Exit(0)
}
func TestHarness(t *testing.T) {
	root := t.TempDir()
	s := Store{root}
	check(t, s.init())
	exe, e := os.Executable()
	check(t, e)
	data, e := os.ReadFile(exe)
	check(t, e)
	t.Setenv("PATH", root+string(os.PathListSeparator)+os.Getenv("PATH"))
	ctx, stop := context.WithTimeout(context.Background(), 20*time.Second)
	defer stop()
	prompt := "first \"quoted\" $x & | %PATH%\nnext 'line' 😀"
	check(t, os.WriteFile(s.path("prompts", "example.txt"), []byte(prompt), 0600))
	for _, h := range harnessCatalog {
		name := h.name
		file := s.path(name)
		if runtime.GOOS == "windows" {
			file += ".exe"
		}
		check(t, os.WriteFile(file, data, 0700))
		j := testJob(t, root)
		j.Action = Action{Type: "harness", Program: name, PromptFile: "prompts/example.txt"}
		manual := Record{ID: token(), Trigger: "manual"}
		want := manual.agentPrompt(prompt)
		if !strings.HasSuffix(want, "\n\n"+prompt) || !strings.Contains(want, "Do not count") || !strings.Contains(want, "reschedule") {
			t.Fatal("missing manual run guidance")
		}
		r := s.execute(task{job: j, ctx: ctx, run: manual})
		if r.SessionID == "" || r.Directory != root || r.Harness != name || r.State != "succeeded" || r.PromptDigest != digest([]byte(want)) {
			t.Fatalf("%+v", r)
		}
		page, e := s.readLog(&r, 0)
		check(t, e)
		if page["result"] != want {
			t.Fatal("changed prompt")
		}
		for _, trigger := range []string{"schedule", "catch-up"} {
			r = s.execute(task{job: j, ctx: ctx, run: Record{ID: token(), Trigger: trigger}})
			page, e = s.readLog(&r, 0)
			check(t, e)
			if r.State != "succeeded" || page["result"] != "Plug Scheduler trigger: "+trigger+".\n\n"+prompt {
				t.Fatalf("unexpected %s prompt: %v", trigger, page)
			}
		}
		j.Action.Mode = "continuing"
		continued := s.execute(task{job: j, ctx: ctx, run: Record{ID: token(), Trigger: "manual", Conversation: r.Conversation}})
		page, e = s.readLog(&continued, 0)
		check(t, e)
		if continued.State != "succeeded" || continued.SessionID != r.SessionID || page["result"] != "continued:"+want {
			t.Fatalf("failed continuation: %+v", continued)
		}
		if name == "claude" {
			custom := j
			custom.Action.Mode = "batch"
			custom.Action.Desktop = true
			custom.Action.Model = "sonnet"
			custom.Action.MaxTurns = 40
			custom.Action.AllowedTools = []string{"Bash", "Read"}
			custom.Action.Env = map[string]string{"FIXTURE_AGENT": "manual"}
			custom.Action.ManualPromptFile = "prompts/manual.md"
			check(t, os.WriteFile(s.path("prompts", "manual.md"), []byte("manual only"), 0600))
			rr := Record{Job: custom.ID, ID: token(), Trigger: "manual", Desktop: true, Mode: "batch"}
			dir, owner := desktopFixture(t, s, custom, rr, time.Minute)
			check(t, desktopLaunch(dir))
			got := s.waitDesktop(task{ctx: ctx, run: rr}, dir, owner, time.Now())
			if got.State != "succeeded" || got.SessionID == "" || got.Mode != "batch" || !got.Desktop {
				t.Fatalf("desktop session: %+v", got)
			}
		}
		// Only the isolated app runner provides an endpoint and confirmed ID.
		if id := os.Getenv("PLUG_SCHEDULER_TEST_CORE"); id != "" && h.Interactive {
			if !strings.HasPrefix(os.Getenv("HC_SESSION"), "plug-scheduler-") || coreID() != id {
				t.Fatal("unexpected endpoint")
			}
			j.Action.Mode = "interactive"
			run := Record{ID: token(), Job: j.ID, State: "running", Trigger: "manual"}
			check(t, s.transaction(func(st *State) (bool, error) { st.Installation = token(); st.Runs = []*Record{&run}; return true, nil }))
			r = s.execute(task{job: j, ctx: ctx, run: run})
			if r.State != "succeeded" || r.Terminal == "" || r.Core != id {
				t.Fatalf("%+v", r)
			}
			b, e := os.ReadFile(s.path("interactive.txt"))
			check(t, e)
			if string(b) != want {
				t.Fatalf("changed prompt %q", b)
			}
			check(t, os.Remove(s.path("interactive.txt")))
		}
	}
}

func TestInteractiveTurnOutcome(t *testing.T) {
	for state, want := range map[string]string{
		"done": "succeeded", "error": "failed", "working": "", "idle": "", "blocked": "", "": "",
	} {
		term := terminalInfo{State: "live", Turn: 1}
		term.Status.State = state
		if got, _ := term.turnOutcome(); got != want {
			t.Errorf("%s: got %q want %q", state, got, want)
		}
		term.State = "finished"
		if got, _ := term.turnOutcome(); got != "" {
			t.Fatal("process exit must use exit status")
		}
	}
}

func TestCompletedTurnRecovery(t *testing.T) {
	term := terminalInfo{State: "live", Turn: 1}
	term.Status.State = "idle"
	const log = "timestamp UTC map[app:codex state:done]\ntimestamp UTC map[app:codex state:idle]\n"
	if !acknowledgedTurn(term, log) || acknowledgedTurn(term, strings.ReplaceAll(log, "done", "blocked")) {
		t.Fatal("expected explicit completion before idle")
	}
	term.Turn++
	if acknowledgedTurn(term, log) {
		t.Fatal("follow-up turn accepted")
	}
	s := Store{t.TempDir()}
	check(t, s.init())
	r := Record{Job: "example", ID: token(), Mode: "interactive", Core: "core", Terminal: "t1", State: "running"}
	check(t, s.transaction(func(st *State) (bool, error) { st.Installation = "test"; st.Runs = []*Record{&r}; return true, nil }))
	r.finish("succeeded", "done")
	turns := []completedTurn{{r, []byte("answer")}}
	if s.recordTurns(turns, "replacement") == nil {
		t.Fatal("wrong installation accepted")
	}
	check(t, s.recordTurns(turns, "test"))
	check(t, s.recordTurns(turns, "test"))
	saved := history(t, s)[0]
	page, err := s.readLog(saved, 0)
	check(t, err)
	if saved.End == nil || saved.State != "succeeded" || page["text"] != "answer" {
		t.Fatal("missing or duplicated outcome")
	}
}

func TestRejectUnverifiedConversation(t *testing.T) {
	for _, data := range []string{
		`{"type":"thread.started","thread_id":"--last"}`,
		`{"type":"item.completed","thread_id":"12345678-abcd-4321-abcd-123456789012"}`,
		`{"type":"result","is_error":true,"session_id":"12345678-abcd-4321-abcd-123456789012","result":"failed"}`,
	} {
		for _, program := range []string{"codex", "claude"} {
			if _, _, err := conversationResult(program, []byte(data)); err == nil {
				t.Fatal("accepted invalid conversation", data)
			}
		}
	}
}

func TestContinuingJobIdentity(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	j := testJob(t, s.root)
	j.Action = Action{Type: "harness", Mode: "continuing", Program: "codex", Prompt: "hello"}
	st := &State{Cursors: map[string]Cursor{}, Conversations: map[string]Conversation{}}
	saved, err := s.apply(st, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})
	check(t, err)
	old := j.ID
	c := Conversation{SessionID: "12345678-abcd-4321-abcd-123456789012", Harness: "codex", Directory: s.root}
	st.Conversations[old] = c
	j.ID = "new name"
	j.Action.Prompt = "another prompt"
	saved, err = s.apply(st, Request{Command: "apply", From: old, Revision: saved["revision"].(string), Text: asJSON(t, j)})
	check(t, err)
	if len(st.Conversations) != 1 || st.Conversations[j.ID] != c {
		t.Fatal("lost conversation after rename")
	}
	j.Action.Program = "claude"
	_, err = s.apply(st, Request{Command: "apply", Revision: saved["revision"].(string), Text: asJSON(t, j)})
	check(t, err)
	if len(st.Conversations) != 0 {
		t.Fatal("kept session after changing assistant")
	}
}

func TestStreamResult(t *testing.T) {
	const id = "12345678-abcd-4321-abcd-123456789012"
	const header = `{"type":"session","id":"` + id + `"}` + "\n"
	const reply = `{"type":"message_end","message":{"role":"assistant","content":[{"type":"thinking","thinking":"hidden"},{"type":"text","text":"answer"}]}}` + "\n"
	const end = `{"type":"agent_end"}`
	var stream sessionStream
	data := header + `{"type":"message_update","delta":"` + strings.Repeat("x", 5<<20) + `"}` + "\n" + reply + end
	for len(data) > 0 {
		n := min(1023, len(data))
		_, err := stream.Write([]byte(data[:n]))
		check(t, err)
		data = data[n:]
	}
	got, answer, err := stream.result()
	check(t, err)
	if got != id || answer != "answer" {
		t.Fatal(got, answer)
	}
	for _, invalid := range []string{
		header + reply, header + end, header + header + reply + end,
		strings.Replace(header, id, "--last", 1) + reply + end,
		header + strings.Replace(reply, "assistant", "toolResult", 1) + end,
		header + strings.Replace(reply, `"role"`, `"stopReason":"error","role"`, 1) + end,
		header + reply + end + "\n" + `{"type":"agent_settled","aborted":true}`,
	} {
		var bad sessionStream
		bad.Write([]byte(invalid))
		if _, _, err := bad.result(); err == nil {
			t.Fatal("accepted invalid reply", invalid)
		}
	}
}

func TestHarnessCapabilities(t *testing.T) {
	j := testJob(t, t.TempDir())
	for _, h := range harnessCatalog {
		for _, mode := range []string{"batch", "continuing", "interactive"} {
			j.Action = Action{Type: "harness", Program: h.name, Prompt: "hello", Mode: mode}
			_, err := decode(asJSON(t, j))
			if (err == nil) != (mode != "interactive" || h.Interactive) {
				t.Fatal(h.name, mode, err)
			}
			j.Action.MaxTurns = 2
			_, err = decode(asJSON(t, j))
			if (err == nil) != (mode != "interactive" && h.ToolOptions) {
				t.Fatal(h.name, mode, err)
			}
		}
	}
}
