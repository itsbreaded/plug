package main

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/gofrs/flock"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type M = map[string]any
type Request struct {
	StartupMode  string `json:"startupMode,omitempty"`
	CheckGuide   bool   `json:"checkGuide,omitempty"`
	CheckBuild   bool   `json:"checkBuild,omitempty"`
	From         string `json:"from,omitempty"`
	PeerID       string `json:"peerId,omitempty"`
	Directory    string `json:"directory,omitempty"`
	IncludeFiles bool   `json:"includeFiles,omitempty"`
	InitialFile  string `json:"initialFile,omitempty"`
	CoreID       string `json:"coreId,omitempty"`
	Command      string `json:"command"`
	Machine      string `json:"machine,omitempty"`
	ID           string `json:"id,omitempty"`
	Text         string `json:"text,omitempty"`
	Installation string `json:"installation,omitempty"`
	Revision     string `json:"revision,omitempty"`
	RequestID    string `json:"requestId,omitempty"`
	Limit        int    `json:"limit,omitempty"`
	Offset       int64  `json:"offset,omitempty"`
}
type Conversation struct {
	SessionID string `json:"sessionId,omitempty"`
	Harness   string `json:"harness,omitempty"`
	Directory string `json:"directory,omitempty"`
}

func (c Conversation) matches(j Job) bool {
	return j.Action.Mode == "continuing" && c.Harness == j.Action.Program && c.Directory == j.Cwd
}

type Record struct {
	Desktop bool `json:"desktop,omitempty"`
	Conversation
	LogBytes     int64      `json:"logBytes,omitempty"`
	ID           string     `json:"id"`
	Job          string     `json:"job"`
	Revision     string     `json:"revision"`
	RequestID    string     `json:"requestId,omitempty"`
	Trigger      string     `json:"trigger"`
	Mode         string     `json:"mode,omitempty"`
	Due          time.Time  `json:"due"`
	Start        *time.Time `json:"start,omitempty"`
	End          *time.Time `json:"end,omitempty"`
	State        string     `json:"state"`
	Reason       string     `json:"reason,omitempty"`
	Code         *int       `json:"code,omitempty"`
	Terminal     string     `json:"terminal,omitempty"`
	Core         string     `json:"core,omitempty"`
	PromptDigest string     `json:"promptDigest,omitempty"`
	Truncated    bool       `json:"truncated,omitempty"`
	Cancel       bool       `json:"cancel,omitempty"`
}
type Definition struct {
	ID        string     `json:"id"`
	Text      string     `json:"text,omitempty"`
	Revision  string     `json:"revision"`
	Error     string     `json:"error,omitempty"`
	Job       *Job       `json:"job,omitempty"`
	Next      *time.Time `json:"next,omitempty"`
	Last      string     `json:"last,omitempty"`
	ActiveRun string     `json:"activeRun,omitempty"`
	modified  time.Time
}
type Cursor struct {
	Revision string
	Next     time.Time
}
type State struct {
	Conversations map[string]Conversation `json:"conversations,omitempty"`
	Retention     *Retention              `json:"retention,omitempty"`
	CleanupError  string                  `json:"cleanupError,omitempty"`
	NamedJobs     bool                    `json:"namedJobs,omitempty"`
	LastRename    string                  `json:"lastRename,omitempty"`
	Installation  string
	StartupMode   string `json:"startupMode,omitempty"`
	Version       string
	Cursors       map[string]Cursor
	Runs          []*Record
	Draining      bool
}

func token() string { var b [16]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func atomic(path string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(path), ".write-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e == nil {
		e = f.Sync()
	}
	if ce := f.Close(); e == nil {
		e = ce
	}
	if e != nil {
		return e
	}
	return replaceFile(f.Name(), path)
}

type Store struct{ root string }

func (s Store) path(parts ...string) string { return filepath.Join(s.root, filepath.Join(parts...)) }
func (s Store) init() error {
	for _, dir := range []string{"jobs", "logs", "scripts", "prompts", "bin"} {
		if err := os.MkdirAll(s.path(dir), 0700); err != nil {
			return err
		}
	}
	return nil
}
func (s Store) running() bool {
	lock := flock.New(s.path("worker.lock"))
	ok, err := lock.TryRLock()
	if ok {
		lock.Unlock()
	}
	return err == nil && !ok
}
func (s Store) transaction(fn func(*State) (bool, error)) error {
	l := flock.New(s.path("state.lock"))
	if e := l.Lock(); e != nil {
		return e
	}
	defer l.Unlock()
	path := s.path("state.json")
	st := State{Cursors: map[string]Cursor{}}
	b, e := os.ReadFile(path)
	if e == nil {
		if err := json.Unmarshal(b, &st); err != nil {
			return fmt.Errorf("invalid scheduler state: %w", err)
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	if st.Version != "" && st.Version != version {
		return fmt.Errorf("incompatible scheduler state %s", st.Version)
	}
	if e = s.recoverRename(&st); e != nil {
		return e
	}
	prior := st.LastRename
	save, e := fn(&st)
	if e != nil || !save {
		if e != nil {
			return errors.Join(e, s.recoverRename(&State{LastRename: prior}))
		}
		return nil
	}
	b, e = json.Marshal(st)
	if e == nil {
		e = atomic(path, b)
	}
	if prior != st.LastRename {
		if e != nil {
			st.LastRename = prior
		}
		return errors.Join(e, s.recoverRename(&st))
	}
	return e
}
func (s Store) read(id string) Definition {
	d := Definition{ID: id, Revision: "-"}
	path := s.path("jobs", id+".json")
	info, e := os.Lstat(path)
	if os.IsNotExist(e) {
		d.Error = "job does not exist"
		return d
	}
	if e == nil && info.Size() > 256<<10 {
		d.Error = "Definition exceeds 256 KiB. Repair the file on disk."
		d.Revision = "invalid"
		return d
	}
	if e != nil || !info.Mode().IsRegular() {
		d.Error = "not a regular job file"
		d.Revision = "invalid"
		return d
	}
	d.modified = info.ModTime()
	b, e := os.ReadFile(path)
	if e != nil {
		d.Error = e.Error()
		d.Revision = "invalid"
		return d
	}
	d.Revision = digest(b)
	d.Text = string(b)
	j, e := decode(d.Text)
	if e != nil {
		d.Error = e.Error()
	} else if j.ID != id {
		d.Error = "id must match file name"
	} else {
		d.Job = &j
	}
	return d
}
func (s Store) list() ([]Definition, error) {
	entries, e := os.ReadDir(s.path("jobs"))
	if e != nil {
		return nil, e
	}
	defs := []Definition{}
	for _, entry := range entries {
		id, ok := strings.CutSuffix(entry.Name(), ".json")
		if !ok || entry.IsDir() {
			continue
		}
		defs = append(defs, s.read(id))
	}
	// Files can also be placed directly in jobs/. Suspend ambiguous IDs
	// on case-sensitive filesystems, including when one file is malformed.
	counts := map[string]int{}
	for _, d := range defs {
		counts[strings.ToLower(d.ID)]++
	}
	for i, d := range defs {
		if counts[strings.ToLower(d.ID)] > 1 {
			defs[i].Job = nil
			defs[i].Error = "Duplicate job name. Rename one file and its id."
		}
	}
	return defs, nil
}
func (s Store) apply(st *State, q Request) (M, error) {
	var j Job
	var e error
	if q.Command == "apply" {
		j, e = decode(q.Text)
		if e != nil {
			return nil, e
		}
		q.ID = j.ID
		if q.From != "" {
			if q.Revision == "-" || q.Revision == "" {
				return nil, errors.New("rename requires the original revision")
			}
			q.ID = q.From
		}
		source := q.ID
		if q.Revision == "-" {
			source = ""
		}
		if err := s.checkName(j.ID, source); err != nil {
			return nil, err
		}
	}
	if !validID(q.ID) {
		return nil, errors.New("invalid job id")
	}
	d := s.read(q.ID)
	if d.Revision == "invalid" || d.Revision != q.Revision {
		return nil, fmt.Errorf("revision conflict for %s, current revision %s. Reload before saving", q.ID, d.Revision)
	}
	path := s.path("jobs", q.ID+".json")
	if q.Command == "remove" {
		if e = os.Remove(path); e != nil {
			return nil, e
		}
		delete(st.Cursors, q.ID)
		delete(st.Conversations, q.ID)
		return M{"id": q.ID}, nil
	}
	if q.Command != "apply" {
		if d.Error != "" {
			return nil, errors.New(d.Error)
		}
		j = *d.Job
		j.Enabled = q.Command == "resume"
		b, _ := json.MarshalIndent(j, "", "  ")
		q.Text = string(b)
	}
	// Use the validated occurrence for the cursor even if it falls due
	// during the atomic file write.
	var next time.Time
	if q.Command != "pause" {
		first, err := j.Schedule.nextForSave(time.Now())
		if err != nil {
			return nil, err
		}
		if j.Enabled {
			next = first
		}
	}
	b := []byte(q.Text)
	if j.ID != q.ID {
		e = s.renameJob(st, d, j.ID, b)
		q.ID = j.ID
	} else if q.Revision == "-" {
		e = s.createJob(q.ID, b)
	} else {
		e = atomic(path, b)
	}
	if e != nil {
		return nil, e
	}
	if c, ok := st.Conversations[d.ID]; ok {
		delete(st.Conversations, d.ID)
		if q.Revision != "-" && c.matches(j) {
			st.Conversations[j.ID] = c
		}
	}
	rev := digest(b)
	st.Cursors[q.ID] = Cursor{rev, next}
	return M{"id": q.ID, "revision": rev, "next": next}, nil
}
func (st *State) find(id string) *Record {
	for _, r := range st.Runs {
		if r.ID == id {
			return r
		}
	}
	return nil
}
func (st *State) active(job string) bool {
	for _, r := range st.Runs {
		if r.End == nil && (job == "" || r.Job == job) {
			return true
		}
	}
	return false
}
func (st *State) add(d Definition, due time.Time, trigger, request string) *Record {
	r := &Record{ID: token(), Job: d.ID, Revision: d.Revision, Due: due, Trigger: trigger, State: "queued", RequestID: request}
	if d.Job != nil {
		r.Desktop = d.Job.Action.Desktop
		r.Mode = d.Job.Action.Mode
		if r.Mode == "" && d.Job.Action.Type == "harness" {
			r.Mode = "batch"
		}
		if r.Mode == "" && d.Job.Action.Type != "harness" {
			r.Mode = "background"
		}
	}
	st.Runs = append(st.Runs, r)
	return r
}
func (r *Record) finish(state, reason string) {
	now := time.Now().UTC()
	r.State = state
	r.End = &now
	r.Reason = reason
}
