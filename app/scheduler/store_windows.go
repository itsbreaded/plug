package main

import (
	"errors"
	"os"
	"time"

	"golang.org/x/sys/windows"
)

// A reader without FILE_SHARE_DELETE can briefly prevent replacing a file.
// Retry only the rename of the flushed temporary file. Replaying a state
// transaction could launch a job twice or repeat a log cleanup.
func replaceFile(from, to string) error {
	for delay := 10 * time.Millisecond; ; delay *= 2 {
		err := os.Rename(from, to)
		if delay > 320*time.Millisecond || (!errors.Is(err, windows.ERROR_ACCESS_DENIED) && !errors.Is(err, windows.ERROR_SHARING_VIOLATION)) {
			return err
		}
		time.Sleep(delay)
	}
}
