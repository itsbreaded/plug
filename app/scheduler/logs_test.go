package main

import (
	"os"
	"strings"
	"testing"
	"time"
)

func TestSharedLog(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	now := time.Now()
	st := State{}
	for _, text := range []string{strings.Repeat("a", 32768) + "tail", "second\nline"} {
		r := &Record{ID: token(), Job: "Daily report", Start: &now}
		st.Runs = append(st.Runs, r)
		l, e := s.openLog(r.Job, r.ID)
		check(t, e)
		_, e = l.Write([]byte(text))
		check(t, e)
		page, e := s.readLog(r, 0)
		check(t, e)
		if page["text"] != text[:min(len(text), 32768)] || page["more"] != (len(text) > 32768) {
			t.Fatal("incorrect live output")
		}
		check(t, l.append(logEntry{Result: r.ID}))
		check(t, l.file.Close())
		r.End = &now
		r.LogBytes = l.size
	}
	files, e := os.ReadDir(s.path("logs"))
	check(t, e)
	if len(files) != 1 || files[0].Name() != "Daily report.log" {
		t.Fatal(files)
	}
	first, second := st.Runs[0], st.Runs[1]
	page, e := s.readLog(first, 32768)
	check(t, e)
	if page["text"] != "tail" || page["result"] != first.ID || page["more"] != false {
		t.Fatal(page)
	}
	// Simulate exceeding the machine quota without writing 100 MiB.
	earlier := now.Add(-time.Minute)
	first.End = &earlier
	first.LogBytes = 100 << 20
	second.End = nil
	s.prune(&st, now.Add(8*24*time.Hour))
	if first.LogBytes == 0 {
		t.Fatal("compacted active log")
	}
	second.End = &now
	s.prune(&st, now)
	page, e = s.readLog(second, 0)
	check(t, e)
	if page["text"] != "second\nline" || page["result"] != second.ID || first.LogBytes != 0 {
		t.Fatal(page)
	}
}

func TestInterruptedLog(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	r := Record{ID: token(), Job: "Morning review"}
	log, e := s.openLog(r.Job, r.ID)
	check(t, e)
	_, e = log.Write([]byte("kept"))
	check(t, e)
	_, e = log.file.WriteString("{")
	check(t, e)
	check(t, log.file.Close())
	s.recoverLog(&r)
	if r.LogBytes != log.size {
		t.Fatal(r.LogBytes, log.size)
	}
	next := Record{ID: token(), Job: r.Job}
	log, e = s.openLog(next.Job, next.ID)
	check(t, e)
	check(t, log.file.Close())
	page, e := s.readLog(&r, 0)
	check(t, e)
	if page["text"] != "kept" {
		t.Fatal(page)
	}
}
