package main

import (
	"errors"
	"slices"
	"strings"
	"testing"
)

func TestRemoteProfile(t *testing.T) {
	const profile = "C:\\Users\\Zoë & 工具"
	for _, tc := range []struct{ platform, override, home, exe string }{
		{"windows", "", profile, profile + "\\.plug-scheduler\\bin\\scheduler.exe"},
		{"windows", profile, profile, profile + "\\.plug-scheduler\\bin\\scheduler.exe"},
		{"linux", "", "/home/user", "/home/user/.plug-scheduler/bin/scheduler"},
		{"linux", "/tmp/isolated", "/tmp/isolated", "/tmp/isolated/.plug-scheduler/bin/scheduler"},
	} {
		t.Run(tc.platform+tc.override, func(t *testing.T) {
			called := false
			_, err := remoteRequest(Request{Command: "status"}, "peer", tc.override, func(_ []byte, args ...string) ([]byte, error) {
				cmd := args[slices.Index(args, "--")+1:]
				switch strings.Join(cmd, " ") {
				case "uname -sm":
					if tc.platform == "linux" {
						return []byte("Linux x86_64\n"), nil
					}
					return nil, errors.New("no uname")
				case "where.exe schtasks.exe":
					return []byte("schtasks.exe"), nil
				case "cmd.exe /d /c cd":
					return []byte(profile + "\\Desktop\r\n"), nil
				case "pwd":
					return []byte("/tmp/desktop\n"), nil
				case "cmd.exe /d /u /c set USERPROFILE":
					if tc.override != "" {
						t.Fatal("probed the desktop profile despite an isolated home")
					}
					return taskXML("USERPROFILE_OLD=C:\\old\r\nUserProfile=" + profile + "\r\n")[2:], nil
				case "printenv HOME":
					return []byte("/home/user\n"), nil
				}
				if !slices.Equal(cmd, []string{tc.exe, "rpc-peer"}) || !slices.Equal(args[:5], []string{"exec", "--on", "peer", "--cwd", tc.home}) {
					t.Fatalf("wrong remote launch: %q", args)
				}
				called = true
				return []byte("{}"), nil
			})
			check(t, err)
			if !called {
				t.Fatal("missing peer request")
			}
		})
	}
}

func TestMissingRemoteProfile(t *testing.T) {
	_, err := remoteRequest(Request{Command: "install"}, "peer", "", func(_ []byte, args ...string) ([]byte, error) {
		switch strings.Join(args[slices.Index(args, "--")+1:], " ") {
		case "uname -sm":
			return nil, errors.New("no uname")
		case "where.exe schtasks.exe":
			return []byte("schtasks.exe"), nil
		case "cmd.exe /d /u /c set USERPROFILE":
			return taskXML("USERPROFILE_OLD=C:\\old\r\n")[2:], nil
		default:
			t.Fatalf("unexpected request without a profile: %q", args)
			return nil, nil
		}
	})
	if err == nil || !strings.Contains(err.Error(), "USERPROFILE") {
		t.Fatalf("missing profile was not reported: %v", err)
	}
}
