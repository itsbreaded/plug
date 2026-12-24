package main

import (
	"context"
	"os"
	"testing"
	"time"
)

func TestSpecificDates(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer func() { stop() }()
	j := testJob(t, s.root)
	now := time.Now()
	dates := []string{now.Add(3 * time.Second).Format(time.RFC3339Nano), now.Add(7 * time.Second).Format(time.RFC3339Nano)}
	j.Schedule = Schedule{Dates: dates}
	request(t, s, Request{Command: "apply", Text: asJSON(t, j), Revision: "-"})
	request(t, s, Request{Command: "run", ID: j.ID, RequestID: "manual"})
	waitFor(t, func() bool { return history(t, s)[0].End != nil })
	if len(s.read(j.ID).Job.Schedule.Dates) != 2 {
		t.Fatal("manual consumed a date")
	}
	waitFor(t, func() bool { d := s.read(j.ID); return d.Job != nil && len(d.Job.Schedule.Dates) == 1 })
	if d := s.read(j.ID); !d.Job.Enabled || d.Job.Schedule.Dates[0] != dates[1] {
		t.Fatal("expected next date")
	}
	stop()
	stop = start(t, s)
	waitFor(t, func() bool { d := s.read(j.ID); return d.Job != nil && !d.Job.Enabled })
	runs := history(t, s)
	if len(runs) != 3 || runs[0].State != "succeeded" || runs[1].State != "succeeded" || runs[2].Trigger != "manual" {
		t.Fatalf("unexpected runs %+v", runs)
	}
}

func TestDateGuards(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	j := testJob(t, s.root)
	now := time.Now()
	first := now.Add(time.Hour)
	last := now.Add(2 * time.Hour)
	j.Schedule = Schedule{Dates: []string{last.Format(time.RFC3339), first.Format(time.RFC3339)}}
	if _, e := decode(asJSON(t, j)); e == nil {
		t.Fatal("dates out of order")
	}
	j.Schedule.Dates[0], j.Schedule.Dates[1] = j.Schedule.Dates[1], j.Schedule.Dates[0]
	st := &State{Cursors: map[string]Cursor{}}
	_, err := s.apply(st, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)})
	check(t, err)
	d := s.read(j.ID)
	r := st.add(d, d.Job.Schedule.anchor, "schedule", "")
	r.finish("failed", "")
	s.completeRun(st, r)
	if s.read(j.ID).Revision != d.Revision {
		t.Fatal("failed run advanced")
	}
	r.finish("succeeded", "")
	r.Revision = "old"
	s.completeRun(st, r)
	if s.read(j.ID).Revision != d.Revision {
		t.Fatal("stale result advanced replacement")
	}
	// Simulate a restart a day late. Never run a date-specific prompt on another day.
	check(t, s.transaction(func(state *State) (bool, error) { state.Cursors = st.Cursors; return true, nil }))
	w := worker{Store: s, active: map[string]task{}}
	_, err = w.tick(context.Background(), func() time.Time { return now.Add(48 * time.Hour) }, nil)
	check(t, err)
	if runs := history(t, s); len(runs) != 1 || runs[0].State != "skipped" {
		t.Fatal("late date was not skipped")
	}
	if _, err = os.Stat(s.path("output")); !os.IsNotExist(err) {
		t.Fatal("launched late")
	}
}
