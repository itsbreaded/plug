package main

import (
	"bytes"
	_ "embed"
	"errors"
	"fmt"
	"os"
	"strings"
	"unicode/utf8"
)

//go:embed agent-guide.md
var guideText string

const guideBegin = "<!-- BEGIN Plug Scheduler -->"
const guideEnd = "<!-- END Plug Scheduler -->"

func managedGuide() string {
	return guideBegin + "\n" + strings.TrimSpace(strings.ReplaceAll(guideText, "\r\n", "\n")) + "\n" + guideEnd
}

// Only the marked section belongs to Plug. Refuse ambiguous boundaries
// rather than consuming unrelated instructions.
func (s Store) guideChange() ([]byte, error) {
	path := s.path("AGENTS.md")
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return []byte(managedGuide() + "\n"), nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, errors.New("expected a regular AGENTS.md file")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return nil, errors.New("expected UTF-8 in AGENTS.md")
	}
	text := string(data)
	before, tail, start := strings.Cut(text, guideBegin)
	if !start && !strings.Contains(text, guideEnd) {
		if text != "" {
			text += "\n\n"
		}
		return []byte(text + managedGuide() + "\n"), nil
	}
	_, after, end := strings.Cut(tail, guideEnd)
	if !start || !end || strings.Count(text, guideBegin) != 1 || strings.Count(text, guideEnd) != 1 {
		return nil, errors.New("repair the Plug Scheduler section markers in AGENTS.md")
	}
	updated := before + managedGuide() + after
	if updated == text {
		return nil, nil
	}
	return []byte(updated), nil
}

func (s Store) guideStatus() string {
	data, err := s.guideChange()
	if err != nil {
		return "unknown"
	}
	if data != nil {
		return "guide"
	}
	return "current"
}

func (s Store) syncGuide() error {
	data, err := s.guideChange()
	if err == nil && data != nil {
		err = atomic(s.path("AGENTS.md"), data)
	}
	if err != nil {
		return fmt.Errorf("update Scheduler AGENTS.md: %w", err)
	}
	return nil
}
