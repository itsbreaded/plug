package main

import (
	"os"
	"strings"
	"testing"
)

func TestJobNames(t *testing.T) {
	for _, name := range []string{"", " ", " Notes", "Notes.", "../a", "a\\b", "a\nb", "--json", "a:b", "CON", "nul.txt", "COM1", "A*", "a?", "a|b", strings.Repeat("é", 65)} {
		if validID(name) {
			t.Errorf("accepted unsafe name %q", name)
		}
	}
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	j := testJob(t, s.root)
	j.ID = "Weekly résumé"
	create := Request{Command: "apply", Revision: "-", Text: asJSON(t, j)}
	rev := request(t, s, create)["revision"].(string)
	request(t, s, Request{Command: "run", ID: j.ID, RequestID: "test"})
	waitFor(t, func() bool { return history(t, s)[0].End != nil })
	old := j.ID
	j.ID = strings.ToUpper(old)
	create.Text = asJSON(t, j)
	if _, err := s.dispatch(create, false); err == nil || !strings.Contains(err.Error(), "already exists") {
		t.Fatalf("duplicate: %v", err)
	}
	rename := Request{Command: "apply", From: old, Revision: "stale", Text: asJSON(t, j)}
	if _, err := s.dispatch(rename, false); err == nil {
		t.Fatal("stale rename")
	}
	rename.Revision = rev
	rev = request(t, s, rename)["revision"].(string)
	rename.From = j.ID
	rename.Revision = rev
	j.ID = "Morning notes"
	rename.Text = asJSON(t, j)
	request(t, s, rename)
	if s.read(j.ID).Job == nil || s.read(old).Job != nil || history(t, s)[0].Job != j.ID {
		t.Fatal("rename lost history or left stale definition")
	}
	page := request(t, s, Request{Command: "logs", ID: history(t, s)[0].ID})
	if !strings.Contains(page["text"].(string), "verified") {
		t.Fatal(page)
	}
	if len(request(t, s, Request{Command: "list"})["jobs"].([]Definition)) != 1 {
		t.Fatal("duplicate files")
	}
}

func TestInterruptedRename(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	stop()
	j := testJob(t, s.root)
	check(t, atomic(s.path("jobs", j.ID+".json"), []byte(asJSON(t, j))))
	old := s.read(j.ID)
	j.ID = "New display"
	text := asJSON(t, j)
	if _, err := decode(strings.Replace(text, "{", `{"name":"extra",`, 1)); err == nil {
		t.Fatal("accepted separate display name")
	}
	// Simulate a process exit between publishing the file and saving state.
	st := State{}
	check(t, s.renameJob(&st, old, j.ID, []byte(text)))
	request(t, s, Request{Command: "list"})
	if s.read(old.ID).Revision != old.Revision || s.read(j.ID).Job != nil {
		t.Fatal("failed to restore prior definition")
	}
	request(t, s, Request{Command: "apply", From: old.ID, Revision: old.Revision, Text: text})
	if s.read(j.ID).Job == nil {
		t.Fatal("retry failed")
	}
	if _, err := os.Stat(s.path("rename.previous")); !os.IsNotExist(err) {
		t.Fatal("backup left behind")
	}
}
