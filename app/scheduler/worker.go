package main

import (
	"context"
	"encoding/json"
	"fmt"
	"github.com/fsnotify/fsnotify"
	"github.com/gofrs/flock"
	"os"
	"time"
)

type task struct {
	run    Record
	job    Job
	ctx    context.Context
	cancel context.CancelFunc
}
type worker struct {
	Store
	active   map[string]task
	results  chan Record
	sweep    time.Time
	policy   Retention
	previous time.Time
	sleep    sleepSample
}

func (s Store) serve(ctx context.Context) error {
	if e := s.init(); e != nil {
		return e
	}
	lock := flock.New(s.path("worker.lock"))
	// A concurrent status probe briefly holds a shared lock.
	acquire, cancel := context.WithTimeout(ctx, time.Second)
	ok, e := lock.TryLockContext(acquire, 20*time.Millisecond)
	cancel()
	if e == context.DeadlineExceeded {
		e = nil
	}
	if e != nil {
		return e
	}
	if !ok {
		return fmt.Errorf("already running: %s", s.root)
	}
	defer lock.Unlock()
	w := worker{Store: s, active: map[string]task{}, results: make(chan Record, 8)}
	watcher, e := fsnotify.NewWatcher()
	if e != nil {
		return e
	}
	defer watcher.Close()
	for _, dir := range []string{s.root, s.path("jobs")} {
		if e = watcher.Add(dir); e != nil {
			return e
		}
	}
	defer os.Remove(s.path("ready"))
	ready := false
	var result *Record
	for {
		deadline, e := w.tick(ctx, time.Now, result)
		if e != nil {
			return e
		}
		if !ready {
			if err := atomic(s.path("ready"), []byte(readyVersion)); err != nil {
				return err
			}
			ready = true
		}
		result = nil
		if ctx.Err() != nil && len(w.active) == 0 {
			return nil
		}
		// The delay is relative to the scan time. Lock contention and disk
		// writes must not push the next deadline further into the future.
		timer := time.NewTimer(time.Until(deadline))
	wait:
		for {
			select {
			case r := <-w.results:
				result = &r
				break wait
			case event := <-watcher.Events:
				if event.Name == s.path("notify") || (len(event.Name) > 5 && event.Name[len(event.Name)-5:] == ".json" && event.Name != s.path("state.json")) {
					break wait
				}
			case <-watcher.Errors:
				break wait
			case <-timer.C:
				break wait
			case <-ctx.Done():
				if len(w.active) > 0 {
					r := <-w.results
					result = &r
				}
				break wait
			}
		}
		timer.Stop()
	}
}

// Bracket the time spent asleep since boot. Subtracting two OS counters
// avoids treating a busy host, a delayed timer or a wall-clock change as sleep.
type sleepSample struct {
	lower, upper time.Duration
	valid        bool
}

func sampleSleep() sleepSample {
	before, ok1 := uptime(false)
	total, ok2 := uptime(true)
	after, ok3 := uptime(false)
	return sleepSample{total - after, total - before, ok1 && ok2 && ok3}
}

func (w *worker) missedReason(due, now time.Time, sleep sleepSample) string {
	if !due.Before(now) {
		return ""
	}
	if w.previous.IsZero() {
		return "Missed while worker was stopped"
	}
	// Only apply the policy across an observed suspend. Allow for counter
	// precision, and don't classify work already due before this scan gap.
	if due.After(w.previous) && sleep.valid && w.sleep.valid && sleep.lower > w.sleep.upper+time.Millisecond {
		return "Missed while the machine was suspended"
	}
	return ""
}

func (w *worker) tick(ctx context.Context, clock func() time.Time, result *Record) (time.Time, error) {
	var now time.Time
	var sleep sleepSample
	delay := 30 * time.Second
	var launch []task
	err := w.transaction(func(st *State) (bool, error) {
		// The controller may hold state.lock across the due time.
		// Sample after acquiring it so start times include the wait.
		now = clock().UTC()
		sleep = sampleSleep()
		dirty := !st.NamedJobs
		st.NamedJobs = true
		if st.Installation == "" {
			st.Installation = token()
			st.Version = version
			dirty = true
		}
		if result != nil {
			if r := st.find(result.ID); r != nil {
				*r = *result
				w.completeRun(st, r)
				dirty = true
			}
			w.active[result.ID].cancel()
			delete(w.active, result.ID)
		}
		for _, r := range st.Runs {
			if r.End != nil {
				continue
			}
			if t, ok := w.active[r.ID]; ok {
				if r.Cancel {
					t.cancel()
				}
			} else if r.State != "queued" {
				if r.Mode == "desktop" || r.Desktop {
					if w.recoverDesktop(r) {
						delay = 100 * time.Millisecond
						continue
					}
					if r.End != nil {
						w.completeRun(st, r)
						dirty = true
						continue
					}
				}
				w.recoverLog(r)
				r.finish("unknown", "Worker restarted. Inspect the previous process before retrying.")
				dirty = true
			} else if r.Cancel {
				r.finish("canceled", "Canceled before dispatch")
				dirty = true
			}
		}
		if st.Retention == nil {
			policy := defaultRetention()
			st.Retention = &policy
			dirty = true
		}
		if now.After(w.sweep) || result != nil || w.policy != *st.Retention {
			w.policy = *st.Retention
			dirty = w.prune(st, now) || dirty
			w.sweep = now.Add(time.Hour)
		}
		// A dropped management request releases its OS lock. Resume dispatch
		// even if the controller died before clearing the drain flag.
		if st.Draining {
			lock := flock.New(w.path("service.lock"))
			if ok, _ := lock.TryLock(); ok {
				lock.Unlock()
				st.Draining = false
				dirty = true
			}
		}
		if ctx.Err() != nil || st.Draining {
			return dirty, nil
		}
		defs, e := w.list()
		if e != nil {
			return false, e
		}
		index := map[string]Definition{}
		for _, d := range defs {
			if d.Job == nil {
				continue
			}
			index[d.ID] = d
			j := d.Job
			if !j.Enabled {
				continue
			}
			c, ok := st.Cursors[d.ID]
			if !ok || c.Revision != d.Revision {
				c = Cursor{d.Revision, j.Schedule.next(d.modified)}
				dirty = true
			}
			if !c.Next.IsZero() && !c.Next.After(now) {
				due := c.Next
				first := due
				// Bound recovery work even after years offline.
				if j.Schedule.Interval > 0 {
					step := time.Duration(j.Schedule.Interval) * time.Second
					due = due.Add(now.Sub(due) / step * step)
				} else if j.Schedule.Cron != "" {
					if now.Sub(due) > 48*time.Hour {
						recent := j.Schedule.next(now.Add(-48 * time.Hour))
						if !recent.After(now) && !recent.IsZero() {
							due = recent
						}
					}
					for next := j.Schedule.next(due); !next.IsZero() && !next.After(now); next = j.Schedule.next(due) {
						due = next
					}
				}
				if first.Before(due) {
					st.add(d, first, "schedule", "").finish("skipped", "Missed earlier occurrences before "+due.Format(time.RFC3339))
				}
				// Classify the latest occurrence, not the oldest one in a backlog.
				missed := w.missedReason(due, now, sleep)
				overlap := st.active(d.ID)
				r := st.add(d, due, "schedule", "")
				if overlap {
					r.finish("skipped", "Previous run still active")
				} else if missed != "" {
					if j.Missed == "latest" {
						r.Trigger = "catch-up"
					} else {
						r.finish("skipped", missed)
					}
				}
				c.Next = j.Schedule.next(now)
				dirty = true
			}
			st.Cursors[d.ID] = c
			if !c.Next.IsZero() && c.Next.Sub(now) < delay {
				delay = c.Next.Sub(now)
			}
		}
		// Definitions can also be replaced or removed directly on disk.
		for id, c := range st.Conversations {
			if d, ok := index[id]; !ok || !c.matches(*d.Job) {
				delete(st.Conversations, id)
				dirty = true
			}
		}
		for id := range st.Cursors {
			if d, ok := index[id]; !ok || !d.Job.Enabled {
				delete(st.Cursors, id)
				dirty = true
			}
		}
		for _, r := range st.Runs {
			if r.State != "queued" || len(launch)+len(w.active) >= 4 {
				continue
			}
			dirty = true
			d, ok := index[r.Job]
			if !ok || d.Revision != r.Revision {
				r.finish("skipped", "Definition changed before dispatch")
				continue
			}
			if len(d.Job.Schedule.Dates) > 0 && r.Trigger != "manual" && now.Local().Format(time.DateOnly) != r.Due.Local().Format(time.DateOnly) {
				r.finish("skipped", "The scheduled date has passed. Review the remaining dates.")
				continue
			}
			if c, ok := st.Conversations[r.Job]; ok && c.matches(*d.Job) {
				r.Conversation = c
			}
			r.State = "running"
			r.Start = &now
			c, cancel := context.WithTimeout(ctx, time.Duration(d.Job.Timeout)*time.Second)
			launch = append(launch, task{*r, *d.Job, c, cancel})
		}
		return dirty, nil
	})
	if err != nil {
		for _, t := range launch {
			t.cancel()
		}
		return time.Time{}, err
	}
	w.previous, w.sleep = now, sleep
	for _, t := range launch {
		w.active[t.run.ID] = t
		go func() { w.results <- w.execute(t) }()
	}
	return now.Add(delay), nil
}
func (s Store) notify() { _ = os.WriteFile(s.path("notify"), []byte(token()), 0600) }

// Specific dates form a sequence of one-time runs. Dispatch only the next
// eligible date, so a failed turn or manual test cannot consume a later one.
func (s Store) completeRun(st *State, r *Record) {
	if r.State != "succeeded" || (r.Trigger == "manual" && r.Mode != "continuing") {
		return
	}
	d := s.read(r.Job)
	if d.Job == nil || d.Revision != r.Revision {
		return
	}
	if r.Mode == "continuing" && r.SessionID != "" {
		if st.Conversations == nil {
			st.Conversations = map[string]Conversation{}
		}
		st.Conversations[r.Job] = r.Conversation
	}
	j := d.Job
	if r.Trigger == "manual" || len(j.Schedule.Dates) == 0 || !j.Enabled || !j.Schedule.anchor.Equal(r.Due) {
		return
	}
	q := Request{Command: "pause", ID: r.Job, Revision: r.Revision}
	if len(j.Schedule.Dates) > 1 {
		j.Schedule.Dates = j.Schedule.Dates[1:]
		b, err := json.MarshalIndent(j, "", "  ")
		if err != nil {
			r.Reason = err.Error()
			return
		}
		q.Command = "apply"
		q.Text = string(b)
	}
	if _, err := s.apply(st, q); err != nil {
		r.Reason = "Run succeeded. Check remaining dates: " + err.Error()
	}
}
