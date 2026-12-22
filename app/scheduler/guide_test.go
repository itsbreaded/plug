package main

import (
	"os"
	"strings"
	"testing"
)

func TestGuideRefresh(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	path := s.path("AGENTS.md")
	if s.guideStatus() != "guide" {
		t.Fatal("missing guide ignored")
	}
	id := token()
	check(t, s.transaction(func(st *State) (bool, error) {
		st.Installation = id
		return true, nil
	}))
	write := func(text string) { check(t, os.WriteFile(path, []byte(text), 0600)) }
	read := func() string { b, err := os.ReadFile(path); check(t, err); return string(b) }
	write("User instructions")
	q := Request{Command: "update-guide", Installation: "stale"}
	if _, err := s.dispatch(q, true); err == nil || read() != "User instructions" {
		t.Fatal("stale write")
	}
	q.Installation = id
	_, err := s.dispatch(q, true)
	check(t, err)
	want := "User instructions\n\n" + managedGuide() + "\nNotes"
	write(read() + "Notes")
	if s.guideStatus() != "current" || read() != want {
		t.Fatal("local notes count as drift")
	}
	write(strings.Replace(want, "scheduler help", "outdated command", 1))
	if s.guideStatus() != "guide" {
		t.Fatal("ignored an edited section")
	}
	check(t, s.syncGuide())
	check(t, s.syncGuide())
	if read() != want {
		t.Fatal("failed to update only the managed section")
	}
	for _, bad := range []string{guideBegin + "\nNotes", want + guideEnd, "\x00\xff"} {
		write(bad)
		if s.guideStatus() != "unknown" || s.syncGuide() == nil || read() != bad {
			t.Fatal("unsafe guide overwritten")
		}
	}
}

func TestGuideExample(t *testing.T) {
	_, rest, ok := strings.Cut(strings.ReplaceAll(guideText, "\r\n", "\n"), "```json\n")
	if !ok {
		t.Fatal("missing example")
	}
	text, _, _ := strings.Cut(rest, "```")
	s := Store{t.TempDir()}
	check(t, s.init())
	stop := start(t, s)
	defer stop()
	waitFor(t, func() bool { return request(t, s, Request{Command: "status"})["installation"] != nil })
	text = strings.Replace(text, `"/home/dev/project"`, asJSON(t, s.root), 1)
	request(t, s, Request{Command: "validate", Text: text})
	request(t, s, Request{Command: "preview", Text: text})
	out := request(t, s, Request{Command: "apply", Text: text, Revision: "-"})
	if out["id"] != "Morning review" || s.read("Morning review").Job.Enabled {
		t.Fatal("guide example must create a paused job")
	}
}
