package main

import (
	"encoding/json"
	"errors"
	"runtime"
	"sort"
	"strconv"
	"strings"
)

type Retention struct {
	OutputDays  int   `json:"outputDays"`
	HistoryDays int   `json:"historyDays"`
	MaxMiB      int64 `json:"maxMiB"`
}

func defaultRetention() Retention { return Retention{OutputDays: 7, HistoryDays: 30, MaxMiB: 100} }

func (p Retention) valid() bool {
	return p.OutputDays >= 1 && p.HistoryDays >= p.OutputDays && p.HistoryDays <= 36500 && p.MaxMiB >= 1 && p.MaxMiB <= 1<<20
}
func (st *State) retentionRevision() string {
	b, _ := json.Marshal(st.Retention)
	return digest(b)
}

// Windows job names that differ only by case share one log file.
func logKey(job string) string {
	if runtime.GOOS == "windows" {
		return strings.ToUpper(job)
	}
	return job
}

type usage struct {
	Bytes           int64  `json:"bytes"`
	Finished        int    `json:"finished"`
	Active          int    `json:"active"`
	Clearable       int64  `json:"clearable"`
	Revision        string `json:"revision"`
	ClearableRuns   int    `json:"clearableRuns"`
	HistoryRevision string `json:"historyRevision"`
	ids             strings.Builder
}

// Bind a confirmation to the eligible runs, including runs beyond the
// current history page. New completions require a fresh confirmation.
func (st *State) usage() map[string]*usage {
	all := &usage{}
	scopes := map[string]*usage{"": all}
	active := map[string]bool{}
	for _, r := range st.Runs {
		if r.Job == "" {
			continue
		}
		u := scopes[r.Job]
		if u == nil {
			u = &usage{}
			scopes[r.Job] = u
		}
		if r.End == nil {
			active[logKey(r.Job)] = true
			u.Active++
			all.Active++
			continue
		}
		u.Finished++
		all.Finished++
		u.Bytes += r.LogBytes
		all.Bytes += r.LogBytes
		u.ids.WriteString(r.ID)
		u.ids.WriteByte(':')
		u.ids.WriteString(strconv.FormatInt(r.LogBytes, 10))
		u.ids.WriteByte(0)
	}
	var jobs []string
	for name := range scopes {
		if name != "" {
			jobs = append(jobs, name)
		}
	}
	sort.Strings(jobs)
	for _, name := range jobs {
		u := scopes[name]
		if u.Finished > 0 && validID(name) && !active[logKey(name)] {
			u.Clearable = u.Bytes
			all.Clearable += u.Bytes
			u.ClearableRuns = u.Finished
			all.ClearableRuns += u.Finished
			u.HistoryRevision = digest([]byte(st.Installation + "\x00" + name + "\x00" + u.ids.String()))
			all.ids.WriteString(u.HistoryRevision)
			if u.Clearable > 0 {
				u.Revision = digest([]byte("output:" + u.HistoryRevision))
			}
		}
		u.ids.Reset()
	}
	if all.ClearableRuns > 0 {
		all.HistoryRevision = digest([]byte(all.ids.String()))
	}
	if all.Clearable > 0 {
		all.Revision = digest([]byte("output:" + all.HistoryRevision))
	}
	all.ids.Reset()
	return scopes
}

func (st *State) retentionInfo() M {
	return M{"policy": st.Retention, "revision": st.retentionRevision(), "usage": st.usage(), "error": st.CleanupError}
}

func (s Store) clearRuns(st *State, q Request) (int64, int, error) {
	scopes := st.usage()
	scope := scopes[q.ID]
	history := q.Command == "clear-history"
	if st.Retention == nil || st.Installation == "" || scope == nil || q.Revision == "" ||
		(history && scope.HistoryRevision != q.Revision) || (!history && scope.Revision != q.Revision) {
		return 0, 0, errors.New("run history changed or unavailable. Refresh and check the selection")
	}
	eligible := func(r *Record) bool {
		u := scopes[r.Job]
		return r.End != nil && (q.ID == "" || q.ID == r.Job) && u != nil && u.ClearableRuns > 0
	}
	drop := map[string]map[string]bool{}
	for _, r := range st.Runs {
		if r.LogBytes <= 0 || !eligible(r) {
			continue
		}
		if drop[r.Job] == nil {
			drop[r.Job] = map[string]bool{}
		}
		drop[r.Job][r.ID] = true
	}
	cleared, err := s.dropOutput(st, drop)
	// Keep history available for retry if any log could not be cleared.
	if err != nil || !history {
		return cleared, 0, err
	}
	kept := st.Runs[:0]
	for _, r := range st.Runs {
		if !eligible(r) {
			kept = append(kept, r)
		}
	}
	removed := len(st.Runs) - len(kept)
	st.Runs = kept
	return cleared, removed, nil
}

func (s Store) dropOutput(st *State, drop map[string]map[string]bool) (int64, error) {
	var failure error
	for job, ids := range drop {
		if err := s.compactLog(job, ids); err != nil {
			failure = errors.Join(failure, err)
			delete(drop, job)
		}
	}
	var cleared int64
	for _, r := range st.Runs {
		if drop[r.Job][r.ID] {
			cleared += r.LogBytes
			r.LogBytes = 0
		}
	}
	return cleared, failure
}
