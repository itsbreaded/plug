package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"golang.org/x/sys/windows"
	"os"
	"os/user"
	"regexp"
	"time"
)

var identifier = regexp.MustCompile("^[a-f0-9]{32}$")

// Only a local panel service operation may prompt. Never elevate job execution,
// normal CLI calls, peer requests or a custom data root.
func panelService(s Store, q Request) (M, error) {
	if (q.Command == "install" && q.Installation != "") || q.StartupMode == "signin" || windows.GetCurrentProcessToken().IsElevated() {
		return s.dispatch(q, true)
	}
	if !serviceCommand(q.Command) || (q.Installation != "" && !identifier.MatchString(q.Installation)) {
		return nil, errors.New("invalid service request")
	}
	if q.Installation != "" {
		var signin bool
		if err := s.transaction(func(st *State) (bool, error) {
			if st.Installation != q.Installation {
				return false, errors.New("installation changed. Refresh before continuing")
			}
			signin = st.StartupMode == "signin"
			return false, nil
		}); err != nil {
			return nil, err
		}
		if signin {
			return s.dispatch(q, true)
		}
	}
	account, err := user.Current()
	if err != nil {
		return nil, err
	}
	exe, err := os.Executable()
	if err != nil {
		return nil, err
	}
	id := token()
	installation := q.Installation
	if installation == "" {
		installation = "-"
	}
	args := fmt.Sprintf("local-service %s %s %s %s", account.Uid, id, q.Command, installation)
	path := s.path("response-" + id + ".json")
	defer os.Remove(path)
	if err = windows.ShellExecute(0, windows.StringToUTF16Ptr("runas"), windows.StringToUTF16Ptr(exe), windows.StringToUTF16Ptr(args), nil, windows.SW_HIDE); err != nil {
		if errors.Is(err, windows.ERROR_CANCELLED) {
			return nil, errors.New("Windows approval canceled. No service changes made")
		}
		return nil, fmt.Errorf("request Windows administrator approval: %w", err)
	}
	deadline := time.Now().Add(75 * time.Second)
	for time.Now().Before(deadline) {
		data, err := os.ReadFile(path)
		if os.IsNotExist(err) {
			time.Sleep(150 * time.Millisecond)
			continue
		}
		if err != nil {
			return nil, err
		}
		var result M
		if err = json.Unmarshal(data, &result); err != nil {
			return nil, err
		}
		if msg, ok := result["error"].(string); ok {
			return nil, errors.New(msg)
		}
		return result, nil
	}
	return nil, errors.New("Windows did not return a result. Refresh service status and use the same account for approval")
}

func localService(s Store, args []string) (M, error) {
	if len(args) != 4 || !identifier.MatchString(args[1]) || !serviceCommand(args[2]) || os.Getenv("PLUG_SCHEDULER_HOME") != "" || !windows.GetCurrentProcessToken().IsElevated() {
		return nil, errors.New("invalid local service request")
	}
	account, err := user.Current()
	if err != nil {
		return nil, err
	}
	if args[0] != account.Uid {
		return nil, errors.New("approve with the same account that runs Plug")
	}
	installation := args[3]
	if installation == "-" {
		installation = ""
	} else if !identifier.MatchString(installation) {
		return nil, errors.New("invalid installation identity")
	}
	result, err := s.dispatch(Request{Command: args[2], Installation: installation}, true)
	if err != nil {
		result = M{"error": err.Error()}
	}
	data, err := json.Marshal(result)
	if err != nil {
		return nil, err
	}
	return nil, atomic(s.path("response-"+args[1]+".json"), data)
}
