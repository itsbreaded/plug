package main

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strings"
)

func (s Store) installedBinary() string {
	name := "scheduler"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	return s.path("bin", name)
}

func releaseFile(platform string) string {
	if platform == "windows" {
		return "scheduler-windows.exe"
	}
	return "scheduler-linux"
}

func releaseHash(dir, platform string) string {
	b, e := os.ReadFile(filepath.Join(dir, "artifacts.json"))
	var sums map[string]string
	if e != nil || json.Unmarshal(b, &sums) != nil {
		return ""
	}
	return sums[releaseFile(platform)]
}

func fileHash(path string) string {
	f, e := os.Open(path)
	if e != nil {
		return ""
	}
	defer f.Close()
	h := sha256.New()
	if _, e = io.Copy(h, f); e != nil {
		return ""
	}
	return fmt.Sprintf("%x", h.Sum(nil))
}

// sha256sum prints the filename after the hash. certutil surrounds its
// (sometimes space-separated) digest with localized status messages.
func checksum(output []byte) string {
	for _, line := range strings.Split(string(output), "\n") {
		value := strings.TrimSpace(line)
		if len(value) > 64 && value[64] == ' ' {
			value = value[:64]
		}
		value = strings.ReplaceAll(value, " ", "")
		if raw, e := hex.DecodeString(value); e == nil && len(raw) == sha256.Size {
			return strings.ToLower(value)
		}
	}
	return ""
}

func buildStatus(platform, installed string) string {
	exe, e := os.Executable()
	if e != nil || installed == "" {
		return "unknown"
	}
	expected := releaseHash(filepath.Dir(exe), platform)
	if raw, e := hex.DecodeString(expected); e != nil || len(raw) != sha256.Size {
		return "unknown"
	}
	if expected == installed {
		return "current"
	}
	return "different"
}
