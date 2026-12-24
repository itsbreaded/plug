package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/gofrs/flock"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func check(t *testing.T, e error) {
	t.Helper()
	if e != nil {
		t.Fatal(e)
	}
}
func testJob(t *testing.T, root string) Job {
	exe, e := os.Executable()
	check(t, e)
	return Job{ID: "example", Version: 1, Enabled: true, Cwd: root, Timeout: 15,
		Schedule: Schedule{At: time.Now().Add(time.Hour).Format(time.RFC3339)},
		Action:   Action{Type: "command", Program: exe, Args: []string{"-test.run=TestChild", "--", "ok"}}}
}
func asJSON(t *testing.T, value any) string {
	b, e := json.Marshal(value)
	check(t, e)
	return string(b)
}
func TestChild(t *testing.T) {
	if len(os.Args) < 3 || os.Args[len(os.Args)-2] != "--" {
		return
	}
	switch os.Args[len(os.Args)-1] {
	case "report-session":
		if err := os.WriteFile(os.Getenv("PLUG_SCHEDULER_SESSION_FILE"), []byte(os.Getenv("TEST_REPORT")), 0600); err != nil {
			os.Exit(13)
		}
	case "run-env":
		err := os.WriteFile("context.txt", []byte(os.Getenv("PLUG_SCHEDULER_TRIGGER")+"|"+os.Getenv("PLUG_SCHEDULER_JOB_ID")+"|"+os.Getenv("PLUG_SCHEDULER_RUN_ID")), 0600)
		if err != nil {
			os.Exit(2)
		}
	case "wait":
		time.Sleep(time.Minute)
	case "fail":
		os.Exit(17)
	case "large":
		fmt.Print(strings.Repeat("x", 5<<20))
	default:
		fmt.Println("verified")
		os.WriteFile("output", []byte("once"), 0600)
	}
	os.Exit(0)
}
func TestRunEnvironment(t *testing.T) {
	t.Setenv("PLUG_SCHEDULER_TRIGGER", "inherited")
	for _, trigger := range []string{"manual", "schedule", "catch-up"} {
		s := Store{t.TempDir()}
		check(t, s.init())
		j := testJob(t, s.root)
		j.ID = "Job with spaces"
		j.Action.Args[2] = "run-env"
		r := Record{ID: token(), Job: j.ID, Trigger: trigger}
		got := s.execute(task{job: j, ctx: context.Background(), run: r})
		if got.State != "succeeded" {
			t.Fatal(got)
		}
		want := trigger + "|" + j.ID + "|" + r.ID
		file := s.path("context.txt")
		b, err := os.ReadFile(file)
		check(t, err)
		if string(b) != want {
			t.Fatal(string(b))
		}
		check(t, os.Remove(file))
		dir, owner := desktopFixture(t, s, j, r, time.Minute)
		check(t, desktopLaunch(dir))
		check(t, owner.Unlock())
		waitFor(t, func() bool { b, _ := os.ReadFile(file); return string(b) == want })
	}
}

func waitFor(t *testing.T, f func() bool) {
	t.Helper()
	until := time.Now().Add(10 * time.Second)
	for time.Now().Before(until) {
		if f() {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatal("condition not reached")
}
func start(t *testing.T, s Store) func() {
	t.Helper()
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- s.serve(ctx) }()
	waitFor(t, func() bool {
		m, e := s.dispatch(Request{Command: "status"}, false)
		return e == nil && m["state"] == "running"
	})
	return func() { stop(); check(t, <-done) }
}
func request(t *testing.T, s Store, q Request) M {
	t.Helper()
	out, e := s.dispatch(q, false)
	check(t, e)
	return out
}
func history(t *testing.T, s Store) []*Record {
	return request(t, s, Request{Command: "history"})["runs"].([]*Record)
}
func TestEditorDiscovery(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	info := request(t, s, Request{Command: "status"})
	dir := t.TempDir()
	check(t, os.Mkdir(filepath.Join(dir, "a folder"), 0700))
	check(t, os.WriteFile(filepath.Join(dir, "hidden.txt"), nil, 0600))
	q := Request{Command: "directories", Directory: dir, Installation: "wrong"}
	if _, err := s.dispatch(q, true); err == nil {
		t.Fatal("stale installation accepted")
	}
	q.Installation = info["installation"].(string)
	page, err := s.dispatch(q, true)
	check(t, err)
	if page["parent"] != filepath.Dir(dir) || asJSON(t, page["items"]) != `["a folder"]` {
		t.Fatal(page)
	}
	if _, ok := page["files"]; ok {
		t.Fatal("folder picker returned files")
	}
	q.IncludeFiles = true
	q.InitialFile = filepath.Join(dir, "hidden.txt")
	q.Directory = s.root
	page, err = s.dispatch(q, true)
	check(t, err)
	if page["directory"] != dir || asJSON(t, page["files"]) != `["hidden.txt"]` {
		t.Fatal(page)
	}
	q.InitialFile = "state.json"
	page, err = s.dispatch(q, true)
	check(t, err)
	if page["directory"] != s.root {
		t.Fatal(page)
	}
	t.Setenv("PATH", dir)
	if len(availableHarnesses()) != 0 {
		t.Fatal("reported a missing harness")
	}
	path := filepath.Join(dir, "codex")
	if runtime.GOOS == "windows" {
		check(t, os.WriteFile(path+".cmd", nil, 0600))
		path = filepath.Join(dir, "node_modules", "@openai", "codex", "node_modules", "@openai", "codex-win32-x64", "vendor", "x86_64-pc-windows-msvc", "bin", "codex.exe")
		check(t, os.MkdirAll(filepath.Dir(path), 0700))
	}
	check(t, os.WriteFile(path, nil, 0700))
	if asJSON(t, availableHarnesses()) != `["codex"]` {
		t.Fatal("did not discover Codex")
	}
	j := testJob(t, dir)
	j.Action = Action{Type: "harness", Program: "codex", Mode: "batch", Prompt: "test"}
	got, _, err := j.prepare(dir)
	check(t, err)
	if got != path {
		t.Fatal(got)
	}
}

func TestAuthoring(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	j := testJob(t, s.root)
	q := Request{Command: "apply", Revision: "-", Text: asJSON(t, j)}
	rev := request(t, s, q)["revision"].(string)
	if _, e := s.dispatch(q, false); e == nil {
		t.Fatal("replaced existing file")
	}
	if _, e := s.dispatch(Request{Command: "remove", ID: j.ID, Revision: rev, Installation: "wrong"}, true); e == nil {
		t.Fatal("stale installation write")
	}
	path := s.path("jobs", "example.json")
	check(t, atomic(path, []byte("{")))
	if s.read(j.ID).Error == "" {
		t.Fatal("malformed definition accepted")
	}
	if _, e := s.dispatch(Request{Command: "remove", ID: j.ID, Revision: rev}, false); e == nil {
		t.Fatal("stale revision deleted")
	}
	j.Timeout = 42
	check(t, atomic(path, []byte(asJSON(t, j))))
	d := s.read(j.ID)
	if d.Job == nil || d.Job.Timeout != 42 {
		t.Fatal(d)
	}
	rev = request(t, s, Request{Command: "pause", ID: j.ID, Revision: d.Revision})["revision"].(string)
	if s.read(j.ID).Job.Enabled {
		t.Fatal("pause failed")
	}
	request(t, s, Request{Command: "resume", ID: j.ID, Revision: rev})
	if !s.read(j.ID).Job.Enabled {
		t.Fatal("resume failed")
	}
	for _, bad := range []string{strings.Replace(q.Text, "example", "../bad", 1), strings.Replace(q.Text, "version", "unknown", 1), strings.Replace(q.Text, "command", "harness", 1), q.Text + "{}"} {
		if _, e := decode(bad); e == nil {
			t.Fatal("invalid job accepted", bad)
		}
	}
}
func TestRunLifecycle(t *testing.T) {
	for _, mode := range []string{"ok", "fail", "cancel", "timeout", "large"} {
		t.Run(mode, func(t *testing.T) {
			s := Store{t.TempDir()}
			stop := start(t, s)
			defer stop()
			j := testJob(t, s.root)
			arg := mode
			if mode == "cancel" || mode == "timeout" {
				arg = "wait"
			}
			if mode == "timeout" {
				j.Timeout = 1
			}
			j.Action.Args[2] = arg
			rev := request(t, s, Request{Command: "apply", Text: asJSON(t, j), Revision: "-"})["revision"].(string)
			q := Request{Command: "run", ID: j.ID, RequestID: "1", Revision: rev}
			id := request(t, s, q)["id"].(string)
			if request(t, s, q)["id"] != id {
				t.Fatal("duplicate")
			}
			if mode == "cancel" {
				waitFor(t, func() bool { return history(t, s)[0].State == "running" })
				q.RequestID = "second"
				if _, e := s.dispatch(q, false); e == nil {
					t.Fatal("overlap")
				}
				request(t, s, Request{Command: "remove", ID: j.ID, Revision: rev})
				request(t, s, Request{Command: "cancel", ID: id})
			}
			waitFor(t, func() bool { return history(t, s)[0].End != nil })
			r := history(t, s)[0]
			want := map[string]string{"ok": "succeeded", "fail": "failed", "cancel": "canceled", "timeout": "timed out", "large": "succeeded"}[mode]
			if r.State != want {
				t.Fatalf("%+v", r)
			}
			if mode == "fail" && (r.Code == nil || *r.Code != 17) {
				t.Fatal("wrong exit")
			}
			if mode == "large" && !r.Truncated {
				t.Fatal("not truncated")
			}
			if mode == "ok" {
				if _, e := os.Stat(filepath.Join(s.root, "output")); e != nil {
					t.Fatal(e)
				}
				if !strings.Contains(request(t, s, Request{Command: "logs", ID: id})["text"].(string), "verified") {
					t.Fatal("no log")
				}
			}
		})
	}
}
func TestProbeDuringStartup(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	probe := flock.New(s.path("worker.lock"))
	check(t, probe.RLock())
	if s.running() {
		t.Fatal("a status check must not look like a running worker")
	}
	release := time.AfterFunc(100*time.Millisecond, func() { probe.Unlock() })
	defer release.Stop()
	stop := start(t, s)
	stop()
}
func TestCalendar(t *testing.T) {
	for _, tc := range []struct{ cron, after, want string }{
		{"30 1 * * *", "2026-11-01T06:30:00Z", "2026-11-02T07:30:00Z"},
		{"30 2 * * *", "2026-03-08T07:00:00Z", "2026-03-09T07:30:00Z"},
	} {
		s := Schedule{Cron: tc.cron, Zone: "America/Chicago"}
		check(t, s.parse())
		after, _ := time.Parse(time.RFC3339, tc.after)
		if got := s.next(after).UTC().Format(time.RFC3339); got != tc.want {
			t.Fatalf("%s != %s", got, tc.want)
		}
	}
}
func TestRecovery(t *testing.T) {
	for _, policy := range []string{"", "skip", "latest"} {
		s := Store{t.TempDir()}
		check(t, s.init())
		j := testJob(t, s.root)
		j.Missed = policy
		j.Schedule = Schedule{Start: time.Now().Add(-time.Hour).Format(time.RFC3339), Interval: 60}
		check(t, s.transaction(func(st *State) (bool, error) {
			_, e := s.apply(st, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})
			c := st.Cursors[j.ID]
			c.Next = c.Next.Add(-time.Hour)
			st.Cursors[j.ID] = c
			st.Runs = []*Record{{ID: "interrupted", State: "running", Job: "old"}}
			return true, e
		}))
		stop := start(t, s)
		waitFor(t, func() bool { rs := history(t, s); return len(rs) >= 3 && rs[0].End != nil })
		stop()
		stop = start(t, s)
		stop()
		rs := history(t, s)
		if len(rs) != 3 || rs[2].State != "unknown" || rs[1].State != "skipped" {
			t.Fatal("invalid recovery")
		}
		if policy == "skip" && rs[0].State != "skipped" || policy != "skip" && (rs[0].State != "succeeded" || rs[0].Trigger != "catch-up") {
			t.Fatal(rs[0])
		}
	}
}

func TestOnceMustStillBeFuture(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	j := testJob(t, s.root)
	j.Enabled = false
	when := time.Now().Add(-time.Minute).UTC()
	j.Schedule.At = when.Format(time.RFC3339Nano)
	check(t, j.Schedule.parse())
	if _, err := j.Schedule.nextForSave(when); err == nil {
		t.Fatal("accepted exact deadline")
	}
	if next, e := j.Schedule.nextForSave(when.Add(-1)); e != nil || !next.Equal(when) {
		t.Fatal(next, e)
	}
	past := asJSON(t, j)
	reject := func(q Request) {
		t.Helper()
		if _, err := s.dispatch(q, false); err == nil || !strings.Contains(err.Error(), "future run time") {
			t.Fatalf("%s: %v", q.Command, err)
		}
	}
	for _, cmd := range []string{"validate", "preview", "apply"} {
		reject(Request{Command: cmd, Revision: "-", Text: past})
	}
	if s.read(j.ID).Revision != "-" {
		t.Fatal("created expired job")
	}
	j.Schedule.At = time.Now().Add(time.Hour).Format(time.RFC3339Nano)
	rev := request(t, s, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})["revision"].(string)
	reject(Request{Command: "apply", Revision: rev, Text: past})
	if s.read(j.ID).Revision != rev {
		t.Fatal("overwrote the original")
	}
	check(t, atomic(s.path("jobs", j.ID+".json"), []byte(past)))
	d := s.read(j.ID)
	if d.Job == nil {
		t.Fatal("expired definition no longer readable")
	}
	reject(Request{Command: "resume", ID: j.ID, Revision: d.Revision})
	request(t, s, Request{Command: "remove", ID: j.ID, Revision: d.Revision})
}

func TestActiveRunBeyondHistoryPage(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	job := testJob(t, s.root)
	check(t, s.createJob(job.ID, []byte(asJSON(t, job))))
	now := time.Now().UTC()
	active := token()
	check(t, s.transaction(func(st *State) (bool, error) {
		st.Installation = token()
		st.Runs = []*Record{
			{ID: active, Job: job.ID, State: "running", Start: &now},
			{ID: token(), Job: job.ID, State: "skipped", End: &now},
		}
		return true, nil
	}))
	status := request(t, s, Request{Command: "status", Limit: 1})
	d := status["jobs"].([]Definition)[0]
	if d.Last != "skipped" || d.ActiveRun != active || len(status["runs"].([]*Record)) != 1 {
		t.Fatal(d)
	}
}

func TestWrapperSessionReport(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	j := testJob(t, s.root)
	j.Action.Args[2] = "report-session"
	const id = "12345678-abcd-4321-abcd-123456789012"
	for _, tc := range []struct{ report, want string }{
		{asJSON(t, M{"harness": "codex", "sessionId": id, "directory": "elsewhere"}), id},
		{asJSON(t, M{"harness": "claude", "sessionId": "--last"}), ""},
		{asJSON(t, M{"harness": "unknown", "sessionId": id}), ""},
		{strings.Repeat("x", 1025), ""},
	} {
		t.Setenv("TEST_REPORT", tc.report)
		r := s.execute(task{job: j, ctx: context.Background(), run: Record{ID: token()}})
		if r.State != "succeeded" || r.SessionID != tc.want || (tc.want != "" && r.Directory != j.Cwd) || (tc.want == "" && r.Reason == "") {
			t.Fatalf("%+v", r)
		}
		if _, err := os.Stat(s.path(".session-" + r.ID)); !os.IsNotExist(err) {
			t.Fatal("session file retained")
		}
	}
}

func TestRunNowRefreshesBeforeClaim(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	j := testJob(t, s.root)
	rev := request(t, s, Request{Command: "apply", Text: asJSON(t, j), Revision: "-"})["revision"].(string)
	q := Request{Command: "run", ID: j.ID, Revision: rev, RequestID: token(), Installation: request(t, s, Request{Command: "status"})["installation"].(string)}
	j.Timeout++
	latest := request(t, s, Request{Command: "apply", Revision: rev, Text: asJSON(t, j)})["revision"].(string)
	if _, err := s.dispatch(q, false); err == nil {
		t.Fatal("ignored explicit CLI revision")
	}
	wrong := q
	wrong.Installation = token()
	if _, err := s.dispatch(wrong, true); err == nil {
		t.Fatal("accepted changed installation")
	}
	first, err := s.dispatch(q, true)
	check(t, err)
	waitFor(t, func() bool { return history(t, s)[0].End != nil })
	runs := history(t, s)
	if len(runs) != 1 || runs[0].Revision != latest || runs[0].State != "succeeded" {
		t.Fatal("did not launch latest definition once")
	}
	request(t, s, Request{Command: "remove", ID: j.ID, Revision: latest})
	again, err := s.dispatch(q, true)
	check(t, err)
	if first["id"] != again["id"] {
		t.Fatal("replayed a manual request")
	}
	q.RequestID = token()
	if _, err := s.dispatch(q, true); err == nil {
		t.Fatal("ran deleted job")
	}
}
