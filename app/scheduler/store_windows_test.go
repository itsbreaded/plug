package main

import (
	"os"
	"testing"
	"time"
)

func TestStateReplacementUnderWindowsReader(t *testing.T) {
	s := Store{t.TempDir()}
	path := s.path("state.json")
	check(t, atomic(path, []byte("{}")))
	reader, err := os.Open(path)
	check(t, err)
	closed := make(chan error, 1)
	time.AfterFunc(80*time.Millisecond, func() { closed <- reader.Close() })
	calls := 0
	err = s.transaction(func(st *State) (bool, error) {
		calls++
		st.Installation = "saved"
		return true, nil
	})
	check(t, <-closed)
	check(t, err)
	if calls != 1 {
		t.Fatal("retried the transaction instead of file replacement")
	}
	check(t, s.transaction(func(st *State) (bool, error) {
		if st.Installation != "saved" {
			t.Fatal("state not persisted")
		}
		return false, nil
	}))
	reader, err = os.Open(path)
	check(t, err)
	err = atomic(path, []byte("{}"))
	check(t, reader.Close())
	if err == nil {
		t.Fatal("persistent lock must return a write error")
	}
	check(t, s.transaction(func(st *State) (bool, error) {
		if st.Installation != "saved" {
			t.Fatal("failed replacement changed state")
		}
		return false, nil
	}))
}
