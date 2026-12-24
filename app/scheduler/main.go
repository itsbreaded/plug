package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/signal"
	"os/user"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

//go:embed job.schema.json
var schema json.RawMessage

const version = "1"
const desktopVersion = version + "+desktop"
const namedVersion = desktopVersion + "+names"
const trackedVersion = namedVersion + "+tracked"
const conversationsVersion = trackedVersion + "+conversations"
const readyVersion = conversationsVersion + "+options"

func main() {
	result, err := handle(os.Args[1:])
	if err != nil {
		json.NewEncoder(os.Stdout).Encode(M{"error": err.Error()})
		os.Exit(1)
	}
	if result != nil {
		json.NewEncoder(os.Stdout).Encode(result)
	}
}
func handle(args []string) (any, error) {
	if len(args) == 2 && args[0] == "desktop-launch" {
		return nil, desktopLaunch(args[1])
	}
	home, e := os.UserHomeDir()
	if e != nil {
		return nil, e
	}
	if runtime.GOOS == "linux" {
		// User units may start before a login shell populates PATH.
		os.Setenv("PATH", os.Getenv("PATH")+":"+filepath.Join(home, ".local", "bin")+":"+filepath.Join(home, "bin"))
	}
	root := os.Getenv("PLUG_SCHEDULER_HOME")
	localPanel := len(args) > 0 && args[0] == "rpc" && root == ""
	if len(args) > 0 && args[0] == "rpc-peer" {
		dir, err := os.Getwd()
		if err != nil {
			return nil, err
		}
		root = filepath.Join(dir, ".plug-scheduler")
		if !strings.EqualFold(filepath.Clean(home), dir) {
			// A custom endpoint can run with an inherited profile. Do not register
			// an account-wide service for a different home.
			os.Setenv("PLUG_SCHEDULER_HOME", root)
		}
		if runtime.GOOS == "windows" {
			retireStage(root)
		}
		args[0] = "rpc"
	}
	if root == "" {
		root = filepath.Join(home, ".plug-scheduler")
	}
	if !filepath.IsAbs(root) {
		return nil, errors.New("PLUG_SCHEDULER_HOME must be absolute")
	}
	s := Store{root}
	if len(args) == 0 || args[0] == "help" || args[0] == "--help" {
		return M{"version": version, "commands": []string{"install [--startup boot|signin] | start | stop | uninstall | status | serve", "update-guide", "schema | validate FILE | preview FILE | list | show ID", "apply FILE --if-absent | apply FILE --revision HASH [--from OLD_NAME]", "retention FILE --revision HASH", "clear-output | clear-history [JOB] --revision HASH", "pause | resume | remove ID --revision HASH", "run ID --request-id KEY [--revision HASH]", "history [JOB] [--limit N] | logs RUN [--offset N] | cancel RUN"}, "root": root, "output": "JSON. Use - to read a definition from stdin."}, nil
	}
	if args[0] == "local-service" {
		return localService(s, args[1:])
	}
	if args[0] == "serve" {
		if len(args) == 2 && args[1] == "--background" {
			detachConsole()
		}
		ctx, done := signal.NotifyContext(context.Background(), os.Interrupt, signalStop())
		defer done()
		return nil, s.serve(ctx)
	}
	if args[0] == "schema" {
		return schema, nil
	}
	q := Request{Command: args[0]}
	rpc := q.Command == "rpc"
	if rpc {
		// Each controller invocation consumes one complete request. Wait for EOF
		// before replying so the host can finish closing its stdin pipe.
		const limit = 2 << 20
		input, err := io.ReadAll(io.LimitReader(os.Stdin, limit+1))
		if err != nil {
			return nil, err
		}
		if len(input) > limit {
			return nil, errors.New("scheduler request too large")
		}
		if e = json.Unmarshal(input, &q); e != nil {
			return nil, e
		}
		if q.Machine != "" {
			return remote(q)
		}
	} else {
		for i := 1; i < len(args); i++ {
			switch args[i] {
			case "--json":
			case "--if-absent":
				q.Revision = "-"
			case "--startup", "--from", "--request-id", "--revision", "--limit", "--offset":
				i++
				if i >= len(args) {
					return nil, errors.New("missing option value")
				}
				switch args[i-1] {
				case "--startup":
					if q.Command != "install" || args[i] == "" {
						return nil, errors.New("use install --startup boot or signin")
					}
					q.StartupMode = args[i]
				case "--from":
					q.From = args[i]
				case "--request-id":
					q.RequestID = args[i]
				case "--revision":
					q.Revision = args[i]
				case "--limit":
					q.Limit, e = strconv.Atoi(args[i])
				case "--offset":
					q.Offset, e = strconv.ParseInt(args[i], 10, 64)
				}
				if e != nil {
					return nil, e
				}
			default:
				if q.ID != "" || strings.HasPrefix(args[i], "--") {
					return nil, errors.New("unknown argument " + args[i])
				}
				q.ID = args[i]
			}
		}
		if q.Command == "retention" || q.Command == "apply" || q.Command == "preview" || q.Command == "validate" {
			var b []byte
			if q.ID == "-" {
				b, e = io.ReadAll(io.LimitReader(os.Stdin, 1<<20))
			} else {
				b, e = os.ReadFile(q.ID)
			}
			if e != nil {
				return nil, e
			}
			q.Text = string(b)
			q.ID = ""
		}
	}
	if q.StartupMode != "" && (runtime.GOOS != "windows" || q.Command != "install" || (q.StartupMode != "boot" && q.StartupMode != "signin")) {
		return nil, errors.New("Windows install requires startup mode boot or signin")
	}
	if localPanel && serviceCommand(q.Command) {
		return panelService(s, q)
	}
	return s.dispatch(q, rpc)
}

func (s Store) info() M {
	account, _ := user.Current()
	name := ""
	if account != nil {
		name = account.Username
	}
	home, _ := os.UserHomeDir()
	startup := "Boot via systemd user service. Requires loginctl linger."
	if runtime.GOOS == "windows" {
		startup = "At boot (S4U). Registration requires administrator rights. Network credentials are unavailable."
	}
	return M{"root": s.root, "account": name, "home": home, "platform": runtime.GOOS + "/" + runtime.GOARCH, "startup": startup, "state": "absent", "version": version}
}

func availableHarnesses() []string {
	available := []string{}
	for _, h := range harnessCatalog {
		if _, err := executable(h.name); err == nil {
			available = append(available, h.name)
		}
	}
	return available
}
func (s Schedule) upcoming(now time.Time) ([]time.Time, error) {
	first, err := s.nextForSave(now)
	if err != nil {
		return nil, err
	}
	if len(s.Dates) > 0 {
		times := []time.Time{}
		for _, date := range s.Dates[:min(5, len(s.Dates))] {
			at, _ := time.Parse(time.RFC3339, date)
			times = append(times, at)
		}
		return times, nil
	}
	next := []time.Time{}
	for t := first; len(next) < 5 && !t.IsZero(); t = s.next(t) {
		next = append(next, t)
	}
	return next, nil
}

func (s Store) dispatch(q Request, rpc bool) (M, error) {
	// Draft schedules use the bundled calculator without an installation,
	// SSH connection, executable lookup or access to job files.
	if rpc && q.Command == "occurrences" {
		var schedule Schedule
		if err := json.Unmarshal([]byte(q.Text), &schedule); err != nil {
			return nil, err
		}
		if err := schedule.parse(); err != nil {
			return nil, err
		}
		next, err := schedule.upcoming(time.Now())
		if err != nil {
			return nil, err
		}
		return M{"next": next}, nil
	}
	if q.Command == "preview" || q.Command == "validate" {
		j, e := decode(q.Text)
		if e != nil {
			return nil, e
		}
		if q.Command == "validate" {
			if _, err := j.Schedule.nextForSave(time.Now()); err != nil {
				return nil, err
			}
			return M{"id": j.ID, "valid": true}, nil
		}
		p, _, e := j.prepare(s.root)
		if e != nil {
			return nil, e
		}
		if j.Action.ManualPromptFile != "" {
			manual := j
			manual.Action.PromptFile = j.Action.ManualPromptFile
			if _, _, e = manual.prepare(s.root); e != nil {
				return nil, fmt.Errorf("manual prompt: %w", e)
			}
		}
		next, err := j.Schedule.upcoming(time.Now())
		if err != nil {
			return nil, err
		}
		return M{"next": next, "resolved": p + " in " + j.Cwd + " · " + j.Action.PromptFile}, nil
	}
	if serviceCommand(q.Command) {
		return (supervisor{s, tool}).service(q, rpc)
	}
	out := s.info()
	if q.Command == "status" {
		out["harnesses"] = availableHarnesses()
		out["harnessCapabilities"] = harnesses
	}
	if _, e := os.Stat(s.path("state.json")); os.IsNotExist(e) {
		if q.Command == "status" || q.Command == "list" {
			return out, nil
		}
		return nil, errors.New("scheduler absent. Install it or start scheduler serve")
	}
	var placement *Record
	var cleanupErr error
	e := s.transaction(func(st *State) (bool, error) {
		if q.Command != "status" && q.Command != "list" && rpc && (q.Installation == "" || q.Installation != st.Installation) {
			return false, errors.New("installation changed. Refresh and verify the Machine")
		}
		if (q.Command == "status" || q.Command == "list") && (st.Installation == "" || s.rolledBackBoot(st)) {
			return false, nil
		}
		out["installation"] = st.Installation
		setStartup(out, st.StartupMode)
		if q.Command == "status" {
			b, _ := os.ReadFile(s.path("ready"))
			if st.Retention != nil {
				out["retention"] = st.retentionInfo()
			}
			options := string(b) == readyVersion
			conversations := options || string(b) == conversationsVersion
			tracked := conversations || string(b) == trackedVersion
			named := tracked || string(b) == namedVersion
			out["sessionOptions"] = options
			out["conversations"] = conversations
			out["trackedDesktop"] = tracked
			out["desktop"] = named || string(b) == desktopVersion
			out["namedJobs"] = named || (len(b) == 0 && st.NamedJobs)
		}
		running := s.running()
		if running {
			out["state"] = "running"
		} else {
			out["state"] = "stopped"
		}
		switch q.Command {
		case "update-guide":
			if st.Installation == "" || st.Draining {
				return false, errors.New("worker unavailable or updating")
			}
			out = M{"guide": s.path("AGENTS.md")}
			return false, s.syncGuide()
		case "clear-output", "clear-history":
			var cleared int64
			var removed int
			cleared, removed, cleanupErr = s.clearRuns(st, q)
			out = M{"cleared": cleared, "removed": removed}
			return cleared > 0 || removed > 0, nil
		case "retention":
			if st.Retention == nil || st.Installation == "" {
				return false, errors.New("update and start the Scheduler worker first")
			}
			if q.Revision != st.retentionRevision() {
				return false, errors.New("retention changed. Refresh and check the settings")
			}
			var policy Retention
			decoder := json.NewDecoder(strings.NewReader(q.Text))
			decoder.DisallowUnknownFields()
			if !json.Valid([]byte(q.Text)) || decoder.Decode(&policy) != nil || !policy.valid() {
				return false, errors.New("use whole positive days and MiB, with history at least as long as output")
			}
			st.Retention = &policy
			out = M{"retention": policy, "revision": st.retentionRevision()}
			return true, nil
		case "open-conversation":
			r := st.find(q.ID)
			if !rpc || r == nil || r.End == nil || !sessionPattern.MatchString(r.SessionID) {
				return false, errors.New("Select a completed session with a conversation ID")
			}
			if err := r.openConversation(st.Installation, q.CoreID); err != nil {
				return false, err
			}
			out["terminal"] = r.Terminal
			return true, nil
		case "place":
			placement = st.find(q.ID)
			if !rpc || placement == nil || placement.Mode != "interactive" || placement.Terminal == "" {
				return false, errors.New("Select a live interactive run")
			}
			return false, nil
		case "directories":
			return false, nil
		case "apply", "pause", "resume", "remove":
			var err error
			out, err = s.apply(st, q)
			return true, err
		case "run":
			if q.RequestID == "" || len(q.RequestID) > 128 {
				return false, errors.New("supply a unique --request-id")
			}
			for _, r := range st.Runs {
				if r.RequestID == q.RequestID {
					if r.Job != q.ID {
						return false, errors.New("request ID already used for another job")
					}
					out = M{"id": r.ID, "state": r.State}
					return false, nil
				}
			}
			if !running || st.Draining {
				return false, errors.New("worker is stopped or draining")
			}
			if !validID(q.ID) {
				return false, errors.New("invalid job id")
			}
			if err := s.checkName(q.ID, q.ID); err != nil {
				return false, err
			}
			d := s.read(q.ID)
			if d.Error != "" {
				return false, errors.New(d.Error)
			}
			// Run now targets the current saved job. The panel revision is a
			// snapshot, which may predate a save or a scheduled date advance.
			// st.add pins this read under the lock. Dispatch still rejects
			// replacements after the claim. CLI callers may pin a revision.
			if !rpc && q.Revision != "" && q.Revision != d.Revision {
				return false, errors.New("definition changed. Check the revision before running")
			}
			if st.active(q.ID) {
				return false, errors.New("job already active")
			}
			r := st.add(d, time.Now().UTC(), "manual", q.RequestID)
			out = M{"id": r.ID, "state": r.State}
			return true, nil
		case "cancel":
			r := st.find(q.ID)
			if r == nil || r.End != nil || !running {
				return false, errors.New("run no longer active")
			}
			r.Cancel = true
			out = M{"id": r.ID, "state": "cancel requested"}
			return true, nil
		case "logs":
			var err error
			out, err = s.readLog(st.find(q.ID), q.Offset)
			return false, err
		case "status", "list", "show", "history":
			limit := q.Limit
			if limit <= 0 {
				limit = 100
			}
			last := map[string]string{}
			active := map[string]string{}
			runs := []*Record{}
			for i := len(st.Runs) - 1; i >= 0; i-- {
				r := st.Runs[i]
				// An active run may be older than the history page or a later skip.
				if r.End == nil && active[r.Job] == "" {
					active[r.Job] = r.ID
				}
				if last[r.Job] == "" {
					last[r.Job] = r.State
				}
				if (q.ID == "" || r.Job == q.ID) && len(runs) < limit {
					runs = append(runs, r)
				}
			}
			if q.Command == "history" || q.Command == "status" {
				out["runs"] = runs
			}
			if q.Command == "history" {
				return false, nil
			}
			defs, err := s.list()
			if err != nil {
				return false, err
			}
			for i := range defs {
				d := &defs[i]
				d.Last = last[d.ID]
				d.ActiveRun = active[d.ID]
				if d.Job != nil && d.Job.Enabled {
					c := st.Cursors[d.ID]
					next := c.Next
					if c.Revision != d.Revision {
						next = d.Job.Schedule.next(time.Now())
					}
					if !next.IsZero() {
						d.Next = &next
					}
				}
				if q.Command == "show" && d.ID == q.ID {
					out = M{"definition": d}
					return false, nil
				}
			}
			if q.Command == "show" {
				return false, fmt.Errorf("job %s not found", q.ID)
			}
			out["jobs"] = defs
			return false, nil
		default:
			return false, errors.New("unknown command. See scheduler help")
		}
	})
	if cleanupErr != nil {
		return nil, errors.Join(cleanupErr, e)
	}
	// Check installation inside the transaction, then release the lock before disk IO.
	if e == nil && q.Command == "status" && out["installation"] != nil {
		if q.CheckGuide {
			out["guideStatus"] = s.guideStatus()
		}
		if q.CheckBuild {
			status := buildStatus(runtime.GOOS, fileHash(s.installedBinary()))
			if status == "current" {
				status = s.guideStatus()
			}
			out["buildStatus"] = status
		}
	}
	if e == nil && placement != nil {
		return out, placeInteractive(*placement, q.Installation)
	}
	if e == nil && q.Command == "directories" {
		dir := q.Directory
		if q.IncludeFiles && q.InitialFile != "" {
			dir = filepath.Dir(resolve(s.root, q.InitialFile))
		}
		if dir == "" {
			dir, _ = os.UserHomeDir()
		}
		if !filepath.IsAbs(dir) {
			return nil, errors.New("Enter an absolute folder path")
		}
		dir = filepath.Clean(dir)
		entries, err := os.ReadDir(dir)
		if err != nil {
			return nil, err
		}
		items := []string{}
		files := []string{}
		for _, entry := range entries {
			if entry.IsDir() {
				items = append(items, entry.Name())
			} else if q.IncludeFiles && entry.Type().IsRegular() {
				files = append(files, entry.Name())
			}
		}
		page := M{"directory": dir, "parent": filepath.Dir(dir), "items": items}
		if q.IncludeFiles {
			page["files"] = files
		}
		return page, nil
	}
	if e == nil && (q.Command == "retention" || q.Command == "apply" || q.Command == "run" || q.Command == "cancel" || q.Command == "remove" || q.Command == "pause" || q.Command == "resume") {
		s.notify()
	}
	return out, e
}
