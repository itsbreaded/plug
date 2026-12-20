package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"strings"
)

// Check both namespaces while holding state.lock. Older definitions may have
// a display name unrelated to their filename.
func (s Store) checkName(id, source string) error {
	defs, err := s.list()
	if err != nil {
		return err
	}
	for _, d := range defs {
		if d.ID == source {
			continue
		}
		if strings.EqualFold(id, d.ID) || (d.Job != nil && strings.EqualFold(id, strings.TrimSpace(d.Job.Name))) {
			return fmt.Errorf("a job named %q already exists on this machine. Choose another name", id)
		}
	}
	return nil
}

// Publish without replacing a file created by another editor since the scan.
func (s Store) createJob(id string, data []byte) error {
	tmp := s.path("jobs", ".new-"+token())
	if err := atomic(tmp, data); err != nil {
		return err
	}
	defer os.Remove(tmp)
	return os.Link(tmp, s.path("jobs", id+".json"))
}

// A rename touches two filenames and state.json. Save the old file until
// the new cursor and history have committed. Recover under the same lock.
type renameIntent struct {
	From, To, Commit, After string
}

func (s Store) renameJob(st *State, old Definition, id string, data []byte) error {
	if st.active(old.ID) || st.active(id) {
		return errors.New("wait for the active run to finish before renaming")
	}
	intent := renameIntent{old.ID, id, token(), digest(data)}
	b, err := json.Marshal(intent)
	if err != nil {
		return err
	}
	if err = atomic(s.path("rename.json"), b); err != nil {
		return err
	}
	if err = os.Rename(s.path("jobs", old.ID+".json"), s.path("rename.previous")); err != nil {
		return err
	}
	previous, err := os.ReadFile(s.path("rename.previous"))
	if err != nil || digest(previous) != old.Revision {
		return errors.New("revision conflict during rename")
	}
	if err = s.createJob(id, data); err != nil {
		return err
	}
	st.LastRename = intent.Commit
	delete(st.Cursors, old.ID)
	for _, run := range st.Runs {
		if run.Job == old.ID {
			run.Job = id
		}
	}
	return nil
}

func (s Store) recoverRename(st *State) error {
	journal := s.path("rename.json")
	b, err := os.ReadFile(journal)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	var op renameIntent
	if json.Unmarshal(b, &op) != nil || !validID(op.From) || !validID(op.To) || op.From == op.To {
		return errors.New("invalid job rename journal")
	}
	backup := s.path("rename.previous")
	if _, err = os.Stat(backup); os.IsNotExist(err) {
		return os.Remove(journal)
	}
	if err != nil {
		return err
	}
	if st.LastRename != op.Commit {
		// Only remove our own uncommitted output. Preserve external edits.
		if s.read(op.To).Revision == op.After {
			if err = os.Remove(s.path("jobs", op.To+".json")); err != nil {
				return err
			}
		}
		original := s.path("jobs", op.From+".json")
		if err = os.Link(backup, original); err != nil {
			if a, e := os.Stat(original); e != nil {
				return err
			} else if b, e := os.Stat(backup); e != nil || !os.SameFile(a, b) {
				return err
			}
		}
	}
	if err = os.Remove(backup); err != nil {
		return err
	}
	return os.Remove(journal)
}
