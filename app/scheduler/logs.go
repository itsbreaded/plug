package main

import (
	"bufio"
	"bytes"
	"encoding/json"
	"errors"
	"io"
	"os"
	"sort"
	"sync"
	"time"
)

type logEntry struct {
	Run    string    `json:"run"`
	Time   time.Time `json:"time"`
	State  string    `json:"state,omitempty"`
	Reason string    `json:"reason,omitempty"`
	Text   string    `json:"text,omitempty"`
	Result string    `json:"result,omitempty"`
}

type jobLog struct {
	sync.Mutex
	file *os.File
	run  string
	size int64
}

func (s Store) logPath(job string) string { return s.path("logs", job+".log") }

// Recover accounting after an abrupt worker exit before the completion
// record was saved. Discard only an incomplete trailing JSON line.
func (s Store) recoverLog(r *Record) {
	if !validID(r.Job) {
		return
	}
	path := s.logPath(r.Job)
	var complete int64
	r.LogBytes = 0
	if err := scanLog(path, func(id string, line []byte) error {
		complete += int64(len(line))
		if id == r.ID {
			r.LogBytes += int64(len(line))
		}
		return nil
	}); err != nil {
		return
	}
	if info, e := os.Stat(path); e == nil && info.Size() > complete {
		if os.Truncate(path, complete) != nil {
			r.Truncated = true
		}
	}
	os.Remove(s.path(".reply-" + r.Job))
	if validID(r.ID) {
		os.Remove(s.path(".session-" + r.ID))
	}
}

func (s Store) openLog(job, run string) (*jobLog, error) {
	if !validID(job) {
		return nil, errors.New("invalid log name")
	}
	f, e := os.OpenFile(s.logPath(job), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if e != nil {
		return nil, e
	}
	l := &jobLog{file: f, run: run}
	if err := l.append(logEntry{State: "running"}); err != nil {
		f.Close()
		return nil, err
	}
	return l, nil
}

func (l *jobLog) append(entry logEntry) error {
	l.Lock()
	defer l.Unlock()
	entry.Time = time.Now().UTC()
	entry.Run = l.run
	b, e := json.Marshal(entry)
	if e != nil {
		return e
	}
	n, e := l.file.Write(append(b, '\n'))
	l.size += int64(n)
	return e
}

func (l *jobLog) Write(b []byte) (int, error) {
	if e := l.append(logEntry{Text: string(b)}); e != nil {
		return 0, e
	}
	return len(b), nil
}

// Ignore incomplete lines from a terminated writer. Only decode the requested
// run's payload. Other runs can have large final replies.
func scanLog(path string, visit func(string, []byte) error) error {
	f, e := os.Open(path)
	if e != nil {
		return e
	}
	defer f.Close()
	reader := bufio.NewReader(f)
	for {
		line, e := reader.ReadBytes('\n')
		if e == io.EOF {
			return nil
		}
		if e != nil {
			return e
		}
		const prefix = `{"run":"`
		if !bytes.HasPrefix(line, []byte(prefix)) {
			if err := visit("", line); err != nil {
				return err
			}
			continue
		}
		end := bytes.IndexByte(line[len(prefix):], '"')
		if end < 0 {
			if err := visit("", line); err != nil {
				return err
			}
			continue
		}
		if err := visit(string(line[len(prefix):len(prefix)+end]), line); err != nil {
			return err
		}
	}
}

func (s Store) readLog(r *Record, offset int64) (M, error) {
	if r == nil || offset < 0 || !validID(r.Job) {
		return nil, errors.New("unknown run or invalid offset")
	}
	var page []byte
	var result string
	found := false
	err := scanLog(s.logPath(r.Job), func(id string, line []byte) error {
		if r.ID != id {
			return nil
		}
		var entry logEntry
		if json.Unmarshal(line, &entry) != nil {
			return nil
		}
		found = true
		if entry.Result != "" {
			result = entry.Result
		}
		skip := min(offset, int64(len(entry.Text)))
		offset -= skip
		text := entry.Text[skip:]
		page = append(page, text[:min(len(text), 32769-len(page))]...)
		return nil
	})
	if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	return M{"text": string(page[:min(len(page), 32768)]), "more": len(page) > 32768, "result": result, "expired": !found && r.End != nil && r.Start != nil}, nil
}

// Compact only idle jobs with expired output. An active job owns its file
// until the worker commits its result under state.lock.
func (s Store) compactLog(job string, drop map[string]bool) error {
	path := s.logPath(job)
	tmp, e := os.CreateTemp(s.path("logs"), ".compact-")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	empty := true
	e = scanLog(path, func(id string, line []byte) error {
		if drop[id] {
			return nil
		}
		empty = false
		_, e := tmp.Write(line)
		return e
	})
	if e == nil {
		e = tmp.Sync()
	}
	closeErr := tmp.Close()
	if os.IsNotExist(e) {
		return nil
	}
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	if empty {
		return os.Remove(path)
	}
	return replaceFile(tmp.Name(), path)
}

func (s Store) prune(st *State, now time.Time) bool {
	policy := defaultRetention()
	if st.Retention != nil {
		if !st.Retention.valid() {
			return false
		}
		policy = *st.Retention
	}
	var total int64
	var finished []*Record
	active := map[string]bool{}
	for _, r := range st.Runs {
		if r.End == nil {
			active[logKey(r.Job)] = true
			continue
		}
		if r.LogBytes > 0 {
			total += r.LogBytes
			finished = append(finished, r)
		}
	}
	sort.Slice(finished, func(i, j int) bool { return finished[i].End.Before(*finished[j].End) })
	drop := map[string]map[string]bool{}
	for _, r := range finished {
		if total <= policy.MaxMiB<<20 && now.Sub(*r.End) < time.Duration(policy.OutputDays)*24*time.Hour {
			break
		}
		if active[logKey(r.Job)] || !validID(r.Job) {
			continue
		}
		if drop[r.Job] == nil {
			drop[r.Job] = map[string]bool{}
		}
		drop[r.Job][r.ID] = true
		total -= r.LogBytes
	}
	previous := st.CleanupError
	st.CleanupError = ""
	if _, err := s.dropOutput(st, drop); err != nil {
		st.CleanupError = err.Error()
	}
	kept := st.Runs[:0]
	for _, r := range st.Runs {
		if r.End == nil || r.LogBytes > 0 || now.Sub(*r.End) < time.Duration(policy.HistoryDays)*24*time.Hour {
			kept = append(kept, r)
		}
	}
	changed := previous != st.CleanupError || len(drop) > 0 || len(kept) != len(st.Runs)
	st.Runs = kept
	return changed
}
