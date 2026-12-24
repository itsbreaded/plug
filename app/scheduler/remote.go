package main

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf16"
)

func transfer(data []byte, args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "hc", args...)
	cmd.Stdin = bytes.NewReader(data)
	out, err := cmd.Output()
	if e, ok := err.(*exec.ExitError); ok {
		if len(out) > 0 && json.Valid(out) {
			return out, nil
		}
		return nil, fmt.Errorf("hc %s: %s %s", args[0], e.Stderr, out)
	}
	return out, err
}

func remote(q Request) (any, error) {
	if q.CoreID == "" || q.CoreID != coreID() {
		return nil, errors.New("hc and Plug are not connected to the same core")
	}
	name := q.Machine
	var peers struct {
		Machines []struct{ Name, ID, State string }
	}
	if err := hcJSON(&peers, "machine", "ls", "--json"); err != nil {
		return nil, err
	}
	id := ""
	for _, p := range peers.Machines {
		if p.Name == name && p.State == "connected" {
			id = p.ID
		}
	}
	if id == "" || (q.PeerID != "" && id != q.PeerID) {
		return nil, errors.New("connected Machine changed. Refresh before continuing")
	}
	q.PeerID = ""
	q.Machine = ""
	if q.Command == "open-conversation" {
		q.CoreID = id
	} else {
		q.CoreID = ""
	}
	return remoteRequest(q, name, os.Getenv("PLUG_SCHEDULER_REMOTE_HOME"), transfer)
}

func remoteRequest(q Request, name, dir string, transfer func([]byte, ...string) ([]byte, error)) (any, error) {
	// A custom peer home (e.g. an isolated core fixture) stays entirely
	// separate from the user's registered service.
	opts := []string{"--on", name}
	call := func(input []byte, args ...string) ([]byte, error) {
		head := append([]string{"exec"}, opts...)
		return transfer(input, append(append(head, "--stdin", "--timeout", "75", "--"), args...)...)
	}
	// A peer can start exec on the Desktop. rpc-peer deliberately uses its
	// working directory as the state root's parent, even with an absolute exe.
	platform := "linux"
	var binary string
	if out, e := call(nil, "uname", "-sm"); e != nil || !strings.HasPrefix(string(out), "Linux ") {
		if _, e = call(nil, "where.exe", "schtasks.exe"); e != nil {
			return nil, errors.New("cannot reach a supported Windows or Linux peer")
		}
		platform = "windows"
		if dir == "" {
			raw, err := call(nil, "cmd.exe", "/d", "/u", "/c", "set", "USERPROFILE")
			if err != nil {
				return nil, err
			}
			dir = windowsProfile(raw)
		}
		if strings.ContainsAny(dir, "\r\n\x00") || !((len(dir) >= 3 && dir[1:3] == `:\`) || strings.HasPrefix(dir, `\\`)) {
			return nil, errors.New("expected an absolute remote USERPROFILE")
		}
		binary = strings.TrimRight(dir, `\`) + `\.plug-scheduler\bin\scheduler.exe`
	} else if !strings.Contains(string(out), "x86_64") {
		return nil, errors.New("Linux target requires x86-64")
	}
	if platform == "linux" {
		if dir == "" {
			home, e := call(nil, "printenv", "HOME")
			if e != nil {
				return nil, e
			}
			dir = strings.TrimSuffix(string(home), "\n")
		}
		if !strings.HasPrefix(dir, "/") || strings.ContainsAny(dir, "\r\n\x00") {
			return nil, errors.New("expected an absolute remote HOME")
		}
		binary = strings.TrimRight(dir, "/") + "/.plug-scheduler/bin/scheduler"
	}
	opts = append(opts, "--cwd", dir)
	remoteHash := func() string {
		var b []byte
		var err error
		if platform == "linux" {
			b, err = call(nil, "sha256sum", "--", binary)
		} else {
			b, err = call(nil, "certutil.exe", "-hashfile", binary, "SHA256")
		}
		if err != nil {
			return ""
		}
		return checksum(b)
	}
	if q.Command == "install" || q.Command == "uninstall" {
		exe, e := os.Executable()
		if e != nil {
			return nil, e
		}
		file := releaseFile(platform)
		ext := ""
		if platform == "windows" {
			ext = ".exe"
		}
		artifact, e := os.ReadFile(filepath.Join(filepath.Dir(exe), file))
		if e != nil {
			return nil, e
		}
		hash := digest(artifact)
		if releaseHash(filepath.Dir(exe), platform) != hash {
			return nil, errors.New("scheduler release manifest mismatch")
		}
		stage := ".plug-scheduler/bin/stage-" + token() + ext
		b, e := transfer(artifact, append(append([]string{"file", "write"}, opts...), stage)...)
		if e != nil {
			return nil, e
		}
		var result struct {
			Path  string
			Bytes int
		}
		if json.Unmarshal(b, &result) != nil || result.Path == "" || result.Bytes != len(artifact) {
			return nil, errors.New("incomplete remote transfer")
		}
		binary = result.Path
		if platform == "windows" {
			binary = strings.ReplaceAll(binary, "/", `\`)
		}
		if platform == "linux" {
			defer call(nil, "rm", "-f", "--", binary)
		}
		if remoteHash() != hash {
			return nil, errors.New("remote checksum mismatch")
		}
		if platform == "linux" {
			if _, e = call(nil, "chmod", "700", binary); e != nil {
				return nil, e
			}
		}
	}
	// Compare on the Plug side, including for peers predating build checks.
	checkBuild := q.CheckBuild && q.Command == "status"
	q.CheckBuild = false
	q.CheckGuide = checkBuild
	payload, _ := json.Marshal(q)
	out, e := call(payload, binary, "rpc-peer")
	if e != nil {
		if q.Command != "status" && q.Command != "list" || !strings.Contains(e.Error(), "spawn_failed") {
			return nil, e
		}
		account, e := call(nil, "whoami")
		if e != nil {
			return nil, e
		}
		return M{"state": "absent", "account": strings.TrimSpace(string(account)), "root": "~/.plug-scheduler", "platform": platform, "startup": "Windows supports boot with administrator rights or sign-in. Linux needs user lingering."}, nil
	}
	if !json.Valid(out) {
		return nil, errors.New("incomplete response. Refresh and check history before retrying")
	}
	if checkBuild {
		var status map[string]json.RawMessage
		if json.Unmarshal(out, &status) == nil && status["installation"] != nil {
			build := buildStatus(platform, remoteHash())
			if build == "current" {
				var guide string
				if json.Unmarshal(status["guideStatus"], &guide) != nil || (guide != "current" && guide != "guide") {
					guide = "unknown"
				}
				build = guide
			}
			delete(status, "guideStatus")
			status["buildStatus"], _ = json.Marshal(build)
			return status, nil
		}
	}
	return json.RawMessage(out), nil
}

// cmd /u preserves Unicode paths. SET lists all matching prefixes, so
// accept only the exact variable and never expand its value as a command.
func windowsProfile(raw []byte) string {
	if len(raw)%2 != 0 {
		return ""
	}
	units := make([]uint16, len(raw)/2)
	if _, err := binary.Decode(raw, binary.LittleEndian, units); err != nil {
		return ""
	}
	for line := range strings.SplitSeq(string(utf16.Decode(units)), "\n") {
		key, value, ok := strings.Cut(strings.TrimSuffix(line, "\r"), "=")
		if ok && strings.EqualFold(key, "USERPROFILE") {
			return value
		}
	}
	return ""
}
