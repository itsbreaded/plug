package main

import (
	"errors"
	"os"
	"strings"
)

var errActive = errors.New("wait for active runs to finish before changing the service")

type completedTurn struct {
	run    Record
	output []byte
}

// Prior workers logged the literal hc status map. An acknowledged first
// turn is recoverable only with an explicit done followed by idle.
func acknowledgedTurn(term terminalInfo, text string) bool {
	if term.State != "live" || term.Turn != 1 || term.Status.State != "idle" {
		return false
	}
	lines := strings.Split(strings.TrimSpace(text), "\n")
	if len(lines) < 2 {
		return false
	}
	for _, app := range []string{"codex", "claude"} {
		suffix := " UTC map[app:" + app + " state:"
		if strings.HasSuffix(lines[len(lines)-2], suffix+"done]") && strings.HasSuffix(lines[len(lines)-1], suffix+"idle]") {
			return true
		}
	}
	return false
}

func (s Store) completedInteractive(r Record, installation string) (completedTurn, bool) {
	term, ok := verifiedTerminal(r, installation)
	if !ok {
		return completedTurn{}, false
	}
	if term.Status.State == "idle" {
		log, err := s.readLog(&r, 0)
		if err != nil || log["more"] == true || !acknowledgedTurn(term, log["text"].(string)) {
			return completedTurn{}, false
		}
		term.Status.State = "done"
	}
	state, reason := term.turnOutcome()
	if state == "" || term.Turn != 1 {
		return completedTurn{}, false
	}
	out := terminalOutput(r, installation)
	after, ok := verifiedTerminal(r, installation)
	if !ok || len(out) == 0 || after.State != "live" || after.Turn != term.Turn || (after.Status.State != "idle" && after.Status.State != term.Status.State) {
		return completedTurn{}, false
	}
	r.finish(state, reason)
	return completedTurn{r, out}, true
}

// The old worker has released its lock. Preserve an outcome it may have
// committed during preflight and append only to the original job log.
func (s Store) recordTurns(turns []completedTurn, installation string) error {
	return s.transaction(func(st *State) (bool, error) {
		if installation != st.Installation {
			return false, errActive
		}
		for _, turn := range turns {
			prev := turn.run
			r := st.find(prev.ID)
			if r == nil || r.End != nil {
				continue
			}
			if r.Job != prev.Job || r.Terminal != prev.Terminal || r.Core != prev.Core || r.Cancel || !validID(r.Job) {
				return false, errActive
			}
			r.State, r.Reason, r.End = prev.State, prev.Reason, prev.End
			s.recoverLog(r)
			f, e := os.OpenFile(s.logPath(r.Job), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
			if e == nil {
				l := jobLog{file: f, run: r.ID}
				e = l.append(logEntry{State: r.State, Reason: r.Reason, Text: string(turn.output[:min(len(turn.output), 4<<20)])})
				e = errors.Join(e, f.Close())
				r.LogBytes += l.size
			}
			r.Truncated = e != nil || len(turn.output) > 4<<20
		}
		return true, nil
	})
}
