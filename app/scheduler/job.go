package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/robfig/cron/v3"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
	_ "time/tzdata"
	"unicode"
)

type Job struct {
	Version int    `json:"version"`
	ID      string `json:"id"`

	Enabled  bool     `json:"enabled"`
	Cwd      string   `json:"cwd"`
	Schedule Schedule `json:"schedule"`
	Action   Action   `json:"action"`
	Missed   string   `json:"missed,omitempty"`
	Timeout  int      `json:"timeoutSeconds,omitempty"`
}
type Schedule struct {
	Cron     string   `json:"cron,omitempty"`
	Zone     string   `json:"zone,omitempty"`
	Dates    []string `json:"dates,omitempty"`
	At       string   `json:"at,omitempty"`
	Start    string   `json:"start,omitempty"`
	Interval int      `json:"intervalSeconds,omitempty"`
	parsed   cron.Schedule
	location *time.Location
	anchor   time.Time
}
type Action struct {
	Type             string            `json:"type"`
	Program          string            `json:"program,omitempty"`
	Args             []string          `json:"args,omitempty"`
	Interpreter      string            `json:"interpreter,omitempty"`
	File             string            `json:"file,omitempty"`
	Desktop          bool              `json:"desktop,omitempty"`
	Model            string            `json:"model,omitempty"`
	MaxTurns         int               `json:"maxTurns,omitempty"`
	AllowedTools     []string          `json:"allowedTools,omitempty"`
	ManualPromptFile string            `json:"manualPromptFile,omitempty"`
	Env              map[string]string `json:"env,omitempty"`
	Mode             string            `json:"mode,omitempty"`
	Prompt           string            `json:"prompt,omitempty"`
	PromptFile       string            `json:"promptFile,omitempty"`
}

// The display name is also a file stem and a positional CLI argument.
// Use the same portable subset on both target platforms.
var reservedDevice = regexp.MustCompile("(?i)^(con|prn|aux|nul|conin\\$|conout\\$|(?:com|lpt)[1-9¹²³]) *$")

func validID(id string) bool {
	stem, _, _ := strings.Cut(id, ".")
	return id != "" && len(id) <= 128 && strings.TrimSpace(id) == id &&
		!strings.HasPrefix(id, "-") && !strings.HasSuffix(id, ".") &&
		!strings.ContainsAny(id, "<>:\"/\\|?*") && strings.IndexFunc(id, unicode.IsControl) < 0 &&
		!reservedDevice.MatchString(stem) && filepath.IsLocal(id+".json")
}

func digest(b []byte) string { return fmt.Sprintf("%x", sha256.Sum256(b)) }

func (a Action) desktop() bool { return a.Mode == "desktop" || a.Desktop }
func (a Action) hasOptions() bool {
	return a.Desktop || a.Model != "" || a.MaxTurns != 0 || a.AllowedTools != nil || a.ManualPromptFile != "" || a.Env != nil
}

var variableName = regexp.MustCompile("^[A-Za-z_][A-Za-z_0-9]*$")

func decode(text string) (Job, error) {
	var j Job
	if len(text) > 256*1024 || !json.Valid([]byte(text)) {
		return j, errors.New("expected one JSON object, at most 256 KiB")
	}
	d := json.NewDecoder(strings.NewReader(text))
	d.DisallowUnknownFields()
	if err := d.Decode(&j); err != nil {
		return j, err
	}
	var fields map[string]json.RawMessage
	json.Unmarshal([]byte(text), &fields)
	if j.Version != 1 {
		return j, errors.New("version must be 1")
	}
	if !validID(j.ID) {
		return j, errors.New("use a file-safe job name up to 128 UTF-8 bytes, without leading hyphens, surrounding spaces, trailing dots or reserved device names")
	}
	if string(fields["enabled"]) != "false" && string(fields["enabled"]) != "true" {
		return j, errors.New("enabled must be boolean")
	}
	if !filepath.IsAbs(j.Cwd) {
		return j, errors.New("cwd must be absolute on the target")
	}
	if fields["missed"] == nil {
		j.Missed = "latest"
	}
	if j.Missed != "skip" && j.Missed != "latest" {
		return j, errors.New("missed must be skip or latest")
	}
	if j.Timeout == 0 && fields["timeoutSeconds"] == nil {
		j.Timeout = 1800
	}
	if j.Timeout < 1 || j.Timeout > 31536000 {
		return j, errors.New("timeoutSeconds out of range")
	}
	a := j.Action
	if a.hasOptions() && (a.Type != "harness" || a.Mode == "interactive") {
		return j, errors.New("session options require One-shot or Continuing")
	}
	if a.MaxTurns < 0 || (a.Program != "claude" && (a.MaxTurns != 0 || a.AllowedTools != nil)) {
		return j, errors.New("turn limits and allowed tools require Claude Code and a positive turn limit when supplied")
	}
	for _, tool := range a.AllowedTools {
		if strings.TrimSpace(tool) == "" || strings.HasPrefix(strings.TrimSpace(tool), "-") || strings.ContainsAny(tool, "\r\n\x00") {
			return j, errors.New("enter one Claude tool per line")
		}
	}
	if a.Model != strings.TrimSpace(a.Model) || strings.HasPrefix(a.Model, "-") || strings.ContainsAny(a.Model, "\x00\r\n") {
		return j, errors.New("invalid model")
	}
	for k, v := range a.Env {
		if !variableName.MatchString(k) || strings.HasPrefix(strings.ToUpper(k), "PLUG_SCHEDULER_") || strings.ContainsRune(v, 0) {
			return j, errors.New("invalid or reserved environment variable")
		}
	}
	switch a.Type {
	case "command":
		if a.Program == "" || a.File != "" || a.Interpreter != "" {
			return j, errors.New("command needs program and optional args")
		}
	case "script":
		if a.Interpreter == "" || a.File == "" || a.Program != "" {
			return j, errors.New("script needs interpreter and file")
		}
	case "harness":
		if (a.Program != "codex" && a.Program != "claude") || (a.Mode != "" && a.Mode != "batch" && a.Mode != "continuing" && a.Mode != "interactive") || a.Args != nil || a.Interpreter != "" || a.File != "" {
			return j, errors.New("harness must be codex or claude in batch, continuing or interactive mode")
		}
		if (a.Prompt == "") == (a.PromptFile == "") {
			return j, errors.New("choose exactly one of prompt or promptFile")
		}
	default:
		return j, errors.New("action.type must be command, script or harness")
	}
	if a.Type != "harness" && (a.Prompt != "" || a.PromptFile != "" || (a.Mode != "" && a.Mode != "background" && a.Mode != "desktop")) {
		return j, errors.New("commands and scripts support background or desktop mode and no prompt")
	}
	return j, j.Schedule.parse()
}

func (s *Schedule) parse() error {
	var err error
	switch {
	case s.Dates != nil:
		if len(s.Dates) == 0 || s.Cron != "" || s.Zone != "" || s.At != "" || s.Start != "" || s.Interval != 0 {
			return errors.New("specific dates require a list of run times only")
		}
		var prior time.Time
		for i, value := range s.Dates {
			at, e := time.Parse(time.RFC3339, value)
			if e != nil || !at.After(prior) {
				return errors.New("use valid dates in increasing order")
			}
			if i == 0 {
				s.anchor = at
			}
			prior = at
		}
	case s.Cron != "" && s.At == "" && s.Start == "" && s.Interval == 0:
		if len(strings.Fields(s.Cron)) != 5 || s.Zone == "" || s.Zone == "Local" {
			return errors.New("schedule requires five cron fields and an IANA zone")
		}
		if s.location, err = time.LoadLocation(s.Zone); err != nil {
			return err
		}
		s.parsed, err = cron.ParseStandard("CRON_TZ=" + s.Zone + " " + s.Cron)
	case s.At != "" && s.Cron == "" && s.Zone == "" && s.Start == "" && s.Interval == 0:
		s.anchor, err = time.Parse(time.RFC3339, s.At)
	case s.Start != "" && s.Interval > 0 && s.Interval <= 31536000 && s.At == "" && s.Cron == "" && s.Zone == "":
		s.anchor, err = time.Parse(time.RFC3339, s.Start)
	default:
		return errors.New("choose at, start with intervalSeconds, or cron with zone")
	}
	return err
}

// Check on submission, never on read. A fired or missed Once job must
// remain available for history, catch-up, manual runs and rescheduling.
func (s Schedule) nextForSave(now time.Time) (time.Time, error) {
	next := s.next(now)
	if len(s.Dates) > 0 && next.IsZero() {
		return next, errors.New("choose a future first date")
	}
	if s.At != "" && next.IsZero() {
		return next, errors.New("Once requires a future run time on the target machine. Choose a later date and time.")
	}
	return next, nil
}

func (s Schedule) next(after time.Time) time.Time {
	if s.parsed != nil {
		t := s.parsed.Next(after).In(s.location)
		// During a backward transition the second copy of a wall time is skipped.
		for !t.IsZero() {
			_, before := t.Add(-24 * time.Hour).Zone()
			_, now := t.Zone()
			if before <= now || t.Add(time.Duration(now-before)*time.Second).Format(time.DateTime) != t.Format(time.DateTime) {
				break
			}
			t = s.parsed.Next(t)
		}
		return t
	}
	if after.Before(s.anchor) {
		return s.anchor
	}
	if s.Interval == 0 {
		return time.Time{}
	}
	step := time.Duration(s.Interval) * time.Second
	return s.anchor.Add((after.Sub(s.anchor)/step + 1) * step)
}
func resolve(root, path string) string {
	if filepath.IsAbs(path) {
		return path
	}
	return filepath.Join(root, path)
}
func (j Job) prepare(root string) (string, string, error) {
	if info, err := os.Stat(j.Cwd); err != nil || !info.IsDir() {
		return "", "", fmt.Errorf("cwd unavailable: %s", j.Cwd)
	}
	a := j.Action
	p := a.Program
	if a.Type == "script" {
		p = a.Interpreter
		if _, err := os.Stat(resolve(root, a.File)); err != nil {
			return "", "", err
		}
	}
	if strings.ContainsAny(p, `/\`) {
		p = resolve(j.Cwd, p)
	}
	program, err := executable(p)
	if err != nil && a.Type == "harness" && a.Desktop {
		if home, e := os.UserHomeDir(); e == nil {
			program, err = executable(filepath.Join(home, ".local", "bin", p))
		}
	}
	if err != nil {
		return "", "", err
	}
	prompt := a.Prompt
	if a.PromptFile != "" {
		info, err := os.Stat(resolve(root, a.PromptFile))
		if err != nil {
			return "", "", err
		}
		if !info.Mode().IsRegular() || info.Size() > 1<<20 {
			return "", "", errors.New("prompt must be a regular file of at most 1 MiB")
		}
		b, err := os.ReadFile(resolve(root, a.PromptFile))
		if err != nil {
			return "", "", err
		}
		prompt = string(b)
		if strings.TrimSpace(prompt) == "" {
			return "", "", errors.New("empty prompt file")
		}
	}
	return program, prompt, nil
}
