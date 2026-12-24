package main

import (
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"os"
	"os/user"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf16"
)

func TestWindowsBootInstallRetry(t *testing.T) {
	home := t.TempDir()
	t.Setenv("USERPROFILE", home)
	t.Setenv("PLUG_SCHEDULER_HOME", "")
	s := Store{filepath.Join(home, ".plug-scheduler")}
	check(t, s.init())
	var calls []string
	failure := errors.New("startup interrupted")
	manager := supervisor{s, func(cmd string, args ...string) (string, error) {
		calls = append(calls, args[0])
		if args[0] == "/Run" {
			// The first tick persisted an identity before readiness was confirmed.
			check(t, s.transaction(func(st *State) (bool, error) {
				st.Installation = token()
				return true, nil
			}))
			return "", failure
		}
		return "", nil
	}}
	install := Request{Command: "install", StartupMode: "boot"}
	for _, legacy := range []bool{false, true} {
		if legacy {
			id := token()
			check(t, s.transaction(func(st *State) (bool, error) {
				st.Installation = id
				st.Runs = []*Record{{ID: id, State: "succeeded", End: new(time.Time)}}
				return true, nil
			}))
			backup := s.installedBinary() + ".previous"
			check(t, os.WriteFile(backup, []byte("previous"), 0600))
			if out := request(t, s, Request{Command: "status"}); out["installation"] != id {
				t.Fatal("ignored recovery binary", out)
			}
			check(t, os.Remove(backup))
			if out := request(t, s, Request{Command: "status"}); out["state"] != "absent" || out["installation"] != nil {
				t.Fatal(out)
			}
			if _, err := manager.service(Request{Command: "start", Installation: id}, true); err == nil {
				t.Fatal("stale start accepted")
			}
		}
		calls = nil
		if _, err := manager.service(install, true); !errors.Is(err, failure) {
			t.Fatal(err)
		}
		if strings.Join(calls, ",") != "/Create,/Run,/Delete" {
			t.Fatal(calls)
		}
		check(t, s.transaction(func(st *State) (bool, error) {
			if st.Installation != "" || st.Draining || (legacy && len(st.Runs) != 1) {
				t.Fatalf("bad rollback: %+v", st)
			}
			return false, nil
		}))
	}
}

func TestWindowsBootTaskAccessDenied(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	denied := errors.New("schtasks.exe: exit status 1. ERROR: Access is denied.")
	manager := supervisor{s, func(string, ...string) (string, error) { return "", denied }}
	err := manager.manageTask("register", "boot")
	if !errors.Is(err, denied) || !strings.Contains(err.Error(), "administrator") || !strings.Contains(err.Error(), "Remote") || !strings.Contains(err.Error(), "same account") {
		t.Fatalf("missing registration guidance or original error: %v", err)
	}
}

func TestWindowsSignInTask(t *testing.T) {
	t.Setenv("PLUG_SCHEDULER_HOME", "")
	s := Store{t.TempDir()}
	account, err := user.Current()
	check(t, err)
	var calls []string
	manager := supervisor{s, func(cmd string, args ...string) (string, error) {
		calls = append(calls, args[0])
		switch args[0] {
		case "/Create":
			data, err := os.ReadFile(args[4])
			check(t, err)
			units := make([]uint16, len(data)/2-1)
			check(t, binary.Read(bytes.NewReader(data[2:]), binary.LittleEndian, units))
			var task struct {
				Command   string `xml:"Actions>Exec>Command"`
				Trigger   string `xml:"Triggers>LogonTrigger>UserId"`
				Principal string `xml:"Principals>Principal>UserId"`
				Logon     string `xml:"Principals>Principal>LogonType"`
				Args      string `xml:"Actions>Exec>Arguments"`
			}
			body := strings.SplitN(string(utf16.Decode(units)), "?>", 2)[1]
			check(t, xml.Unmarshal([]byte(body), &task))
			if task.Trigger != account.Uid || task.Principal != account.Uid || task.Logon != "InteractiveToken" || filepath.Base(task.Command) != "conhost.exe" || task.Args != `--headless "`+s.installedBinary()+`" "serve"` || strings.Contains(body, "BootTrigger") || strings.Contains(body, "Repetition") {
				t.Fatalf("wrong sign-in task: %+v", task)
			}
		case "/Run":
			return "", errors.New("no desktop session")
		}
		return "", nil
	}}
	_, err = manager.service(Request{Command: "install", StartupMode: "signin"}, true)
	if err == nil || !strings.Contains(err.Error(), "Sign-in task installed") {
		t.Fatalf("startup outcome: %v", err)
	}
	if s.guideStatus() != "current" {
		t.Fatal("deferred sign-in did not install guide")
	}
	out, err := (Store{s.root}).dispatch(Request{Command: "status"}, true)
	check(t, err)
	if out["startupMode"] != "signin" || out["state"] != "stopped" {
		t.Fatal(out)
	}
	id := out["installation"].(string)
	for _, q := range []Request{{Command: "install", Installation: id, StartupMode: "boot"}, {Command: "uninstall", Installation: "stale"}} {
		if _, err = manager.service(q, true); err == nil {
			t.Fatal("accepted invalid service change")
		}
	}
	if _, err = manager.service(Request{Command: "install", Installation: id}, true); err == nil {
		t.Fatal("failed replacement accepted")
	}
	_, err = manager.service(Request{Command: "uninstall", Installation: id}, true)
	check(t, err)
	if strings.Join(calls, ",") != "/Create,/Run,/Create,/Run,/Delete" {
		t.Fatal(calls)
	}
	out, err = s.dispatch(Request{Command: "status"}, true)
	check(t, err)
	if out["state"] != "absent" || out["startupMode"] != nil {
		t.Fatal(out)
	}
}

func TestWindowsBootTaskXML(t *testing.T) {
	s := Store{filepath.Join(t.TempDir(), "Café & 工具 🚀")}
	check(t, s.init())
	var path string
	manager := supervisor{s, func(cmd string, args ...string) (string, error) {
		if cmd != "schtasks.exe" || args[0] != "/Create" || args[3] != "/XML" {
			t.Fatalf("unexpected registration: %s %v", cmd, args)
		}
		path = args[4]
		data, err := os.ReadFile(path)
		check(t, err)
		if !bytes.HasPrefix(data, []byte{0xff, 0xfe}) || len(data)%2 != 0 {
			t.Fatal("expected UTF-16LE task XML with BOM")
		}
		units := make([]uint16, len(data)/2-1)
		check(t, binary.Read(bytes.NewReader(data[2:]), binary.LittleEndian, units))
		text := string(utf16.Decode(units))
		body, ok := strings.CutPrefix(text, `<?xml version="1.0" encoding="UTF-16"?>`)
		if !ok {
			t.Fatal("encoding declaration does not match bytes")
		}
		var task struct {
			Command  string `xml:"Actions>Exec>Command"`
			Args     string `xml:"Actions>Exec>Arguments"`
			Boot     bool   `xml:"Triggers>BootTrigger>Enabled"`
			Fallback []struct {
				Enabled  bool
				UserID   string `xml:"UserId"`
				Interval string `xml:"Repetition>Interval"`
				Duration string `xml:"Repetition>Duration"`
				Stop     bool   `xml:"Repetition>StopAtDurationEnd"`
			} `xml:"Triggers>LogonTrigger"`
			Instances  string `xml:"Settings>MultipleInstancesPolicy"`
			Descriptor string `xml:"RegistrationInfo>SecurityDescriptor"`
			Logon      string `xml:"Principals>Principal>LogonType"`
		}
		check(t, xml.Unmarshal([]byte(body), &task))
		account, err := user.Current()
		check(t, err)
		if !strings.Contains(task.Descriptor, "(A;;FRFX;;;"+account.Uid+")") {
			t.Fatal("missing read and execute permission")
		}
		if len(task.Fallback) != 1 || task.Instances != "IgnoreNew" {
			t.Fatalf("missing duplicate-safe sign-in fallback: %+v", task)
		}
		fallback := task.Fallback[0]
		if !fallback.Enabled || fallback.UserID != account.Uid || fallback.Interval != "PT3M" || fallback.Duration != "PT20M" || fallback.Stop {
			t.Fatalf("wrong sign-in retries: %+v", fallback)
		}
		if task.Command != s.path("bin", "scheduler.exe") || task.Args != "serve" || !task.Boot || task.Logon != "S4U" {
			t.Fatalf("wrong boot task: %+v", task)
		}
		return "", errors.New("malformed XML")
	}}
	err := manager.manageTask("register", "boot")
	if err == nil || !strings.Contains(err.Error(), "malformed XML") || strings.Contains(err.Error(), "administrator") {
		t.Fatalf("misleading error: %v", err)
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("temporary definition left behind")
	}
}
