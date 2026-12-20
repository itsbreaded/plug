package main

import (
	"context"
	"os"
	"testing"
	"time"
)

func TestLateWake(t *testing.T) {
	for _, late := range []time.Duration{5181 * time.Millisecond, 8367 * time.Millisecond, 90 * time.Second} {
		t.Run(late.String(), func(t *testing.T) {
			w := worker{Store: Store{t.TempDir()}, active: map[string]task{}, results: make(chan Record, 1)}
			check(t, w.init())
			now := time.Now().UTC()
			due := now.Add(time.Minute)
			j := testJob(t, w.root)
			j.Schedule = Schedule{At: due.Format(time.RFC3339Nano)}
			j.Missed = "skip"
			check(t, atomic(w.path("jobs", j.ID+".json"), []byte(asJSON(t, j))))
			ctx, cancel := context.WithCancel(context.Background())
			defer cancel()
			at := now
			clock := func() time.Time { return at }
			_, err := w.tick(ctx, clock, nil)
			check(t, err)
			at = due.Add(late)
			_, err = w.tick(ctx, clock, nil)
			check(t, err)
			runs := history(t, w.Store)
			if len(runs) != 1 || runs[0].State != "running" {
				t.Fatalf("late dispatch: %s", asJSON(t, runs))
			}
			select {
			case result := <-w.results:
				if result.State != "succeeded" || result.Trigger != "schedule" || !result.Due.Equal(due) {
					t.Fatalf("%+v", result)
				}
				at = at.Add(time.Second)
				_, err = w.tick(ctx, clock, &result)
				check(t, err)
			case <-time.After(10 * time.Second):
				t.Fatal("command did not finish")
			}
			data, err := os.ReadFile(w.path("output"))
			check(t, err)
			if string(data) != "once" || len(history(t, w.Store)) != 1 {
				t.Fatal("expected exactly one execution")
			}
		})
	}
}

func TestMissedReason(t *testing.T) {
	if !sampleSleep().valid {
		t.Fatal("unable to read system sleep counters")
	}
	now := time.Now().UTC()
	prior := now.Add(-time.Minute)
	w := worker{previous: prior, sleep: sleepSample{lower: time.Second, upper: time.Second + time.Millisecond, valid: true}}
	resumed := sleepSample{lower: time.Minute, upper: time.Minute, valid: true}
	for _, tc := range []struct {
		name   string
		due    time.Time
		sample sleepSample
		missed bool
	}{
		{"asleep", prior.Add(time.Second), resumed, true},
		{"due before suspend", prior, resumed, false},
		{"due on wake", now, resumed, false},
		{"counter unavailable", prior.Add(time.Second), sleepSample{}, false},
		{"preempted between samples", prior.Add(time.Second), sleepSample{time.Second, 2 * time.Minute, true}, false},
	} {
		if (w.missedReason(tc.due, now, tc.sample) != "") != tc.missed {
			t.Error(tc.name)
		}
	}
}

func TestLateWorkerWithLockContention(t *testing.T) {
	s := Store{t.TempDir()}
	stop := start(t, s)
	defer stop()
	j := testJob(t, s.root)
	due := time.Now().Add(time.Second)
	j.Schedule.At = due.Format(time.RFC3339Nano)
	// Publish and notify while still holding the same lock used by controllers.
	// Keep the live worker from dispatching until past the old cutoff.
	check(t, s.transaction(func(st *State) (bool, error) {
		if _, e := s.apply(st, Request{Command: "apply", Revision: "-", Text: asJSON(t, j)}); e != nil {
			return false, e
		}
		s.notify()
		time.Sleep(time.Until(due.Add(5500 * time.Millisecond)))
		return true, nil
	}))
	waitFor(t, func() bool { rs := history(t, s); return len(rs) == 1 && rs[0].End != nil })
	r := history(t, s)[0]
	if r.State != "succeeded" || r.Trigger != "schedule" || r.Start == nil || r.Start.Sub(due) < 5*time.Second {
		t.Fatalf("late wake: %+v", r)
	}
}
