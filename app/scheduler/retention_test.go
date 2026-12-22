package main

import (
	"os"
	"testing"
	"time"
)

func TestRetentionSettings(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer func() { stop() }()
	status := func() M { return request(t, s, Request{Command: "status"}) }
	waitFor(t, func() bool { return status()["retention"] != nil })
	info := status()
	revision := info["retention"].(M)["revision"].(string)
	q := Request{Command: "retention", Installation: info["installation"].(string), Revision: revision}
	for _, data := range []string{`{}`, `{"outputDays":1,"historyDays":1,"maxMiB":0}`, `{"outputDays":2,"historyDays":1,"maxMiB":5}`, `{"outputDays":1,"historyDays":3,"maxMiB":5,"extra":true}`} {
		q.Text = data
		if _, err := s.dispatch(q, true); err == nil {
			t.Fatal(data)
		}
	}
	now := time.Now()
	check(t, s.transaction(func(st *State) (bool, error) {
		for _, days := range []int{2, 4} {
			at := now.Add(-time.Duration(days) * 24 * time.Hour)
			r := &Record{ID: token(), Job: "Report", Start: &at, End: &at}
			l, e := s.openLog(r.Job, r.ID)
			if e != nil {
				return false, e
			}
			if e = l.file.Close(); e != nil {
				return false, e
			}
			r.LogBytes = l.size
			st.Runs = append(st.Runs, r)
		}
		return true, nil
	}))
	policy := Retention{OutputDays: 1, HistoryDays: 3, MaxMiB: 1}
	q.Text = asJSON(t, policy)
	_, err := s.dispatch(q, true)
	check(t, err)
	if _, err = s.dispatch(q, true); err == nil {
		t.Fatal("accepted stale settings")
	}
	waitFor(t, func() bool { runs := history(t, s); return len(runs) == 1 && runs[0].LogBytes == 0 })
	stop()
	stop = start(t, s)
	if got := status()["retention"].(M)["policy"].(*Retention); *got != policy {
		t.Fatal(got)
	}
	if _, e := os.Stat(s.logPath("Report")); !os.IsNotExist(e) {
		t.Fatal(e)
	}
}

func TestClearOutput(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	now := time.Now()
	p := defaultRetention()
	id := token()
	add := func(job string, active bool) {
		check(t, s.transaction(func(st *State) (bool, error) {
			st.Retention = &p
			st.Installation = id
			r := &Record{ID: token(), Job: job, Start: &now}
			if !active {
				r.End = &now
			}
			log, e := s.openLog(job, r.ID)
			if e != nil {
				return false, e
			}
			if e = log.file.Close(); e != nil {
				return false, e
			}
			r.LogBytes = log.size
			st.Runs = append(st.Runs, r)
			return true, nil
		}))
	}
	add("Report", false)
	add("Live", false)
	add("Live", true)
	usageFor := func(job string) *usage {
		out := request(t, s, Request{Command: "status", Limit: 1})
		return out["retention"].(M)["usage"].(map[string]*usage)[job]
	}
	if usageFor("Live").Clearable != 0 {
		t.Fatal("active shared log targeted")
	}
	q := Request{Command: "clear-output", Installation: id, Revision: usageFor("").Revision}
	add("Second", false)
	if _, err := s.dispatch(q, true); err == nil {
		t.Fatal("accepted stale cleanup")
	}
	q.ID = "Report"
	q.Revision = usageFor("Report").Revision
	// A failed compaction must leave the scope available for a retry.
	path := s.logPath("Report")
	check(t, os.Rename(path, path+".held"))
	check(t, os.Mkdir(path, 0700))
	if _, err := s.dispatch(q, true); err == nil || usageFor("Report").Bytes == 0 {
		t.Fatal("inaccessible log reported cleared")
	}
	check(t, os.Remove(path))
	check(t, os.Rename(path+".held", path))
	_, err := s.dispatch(q, true)
	check(t, err)
	if usageFor("Report").Bytes != 0 || usageFor("Second").Bytes == 0 {
		t.Fatal("scope")
	}
	q.ID = ""
	q.Revision = usageFor("").Revision
	_, err = s.dispatch(q, true)
	check(t, err)
	if usageFor("").Clearable != 0 || usageFor("Live").Bytes == 0 || len(history(t, s)) != 4 {
		t.Fatal("history or live log lost")
	}
	if _, err = s.dispatch(q, true); err == nil {
		t.Fatal("accepted repeated deletion")
	}
	// History includes runs without any remaining log data.
	q.Command = "clear-history"
	q.Revision = usageFor("").HistoryRevision
	add("New", false)
	if _, err = s.dispatch(q, true); err == nil {
		t.Fatal("deleted a later run")
	}
	q.ID = "New"
	q.Revision = usageFor(q.ID).Revision
	if _, err = s.dispatch(q, true); err == nil {
		t.Fatal("used output confirmation to delete history")
	}
	q.Revision = usageFor(q.ID).HistoryRevision
	out, err := s.dispatch(q, true)
	check(t, err)
	if out["removed"] != 1 || len(history(t, s)) != 4 {
		t.Fatal(out)
	}
	if _, e := os.Stat(s.logPath("New")); !os.IsNotExist(e) {
		t.Fatal(e)
	}
	q.ID = ""
	add("Archive", false)
	q.Revision = usageFor("").HistoryRevision
	bad := q
	bad.Installation = token()
	if _, err = s.dispatch(bad, true); err == nil {
		t.Fatal("accepted stale installation")
	}
	out, err = s.dispatch(q, true)
	check(t, err)
	if out["removed"] != 3 || len(history(t, s)) != 2 || usageFor("Live").Finished != 1 || usageFor("Live").Active != 1 {
		t.Fatal(out)
	}
	if _, e := os.Stat(s.logPath("Archive")); !os.IsNotExist(e) {
		t.Fatal(e)
	}
}
