package main

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestBuildCheck(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "worker")
	if fileHash(file) != "" || releaseHash(dir, "linux") != "" {
		t.Fatal("missing files reported as verified")
	}
	data := []byte("test build")
	want := digest(data)
	check(t, os.WriteFile(file, data, 0600))
	if fileHash(file) != want {
		t.Fatal("wrong worker hash")
	}
	check(t, os.WriteFile(filepath.Join(dir, "artifacts.json"), []byte(asJSON(t, M{"scheduler-linux": want, "scheduler-windows.exe": "windows"})), 0600))
	if releaseHash(dir, "linux") != want || releaseHash(dir, "windows") != "windows" {
		t.Fatal("wrong platform")
	}
	var pairs []string
	for i := 0; i < len(want); i += 2 {
		pairs = append(pairs, want[i:i+2])
	}
	for _, output := range []string{want + "  /path with spaces", "SHA256\r\n" + strings.ToUpper(want) + "\r\nDone", strings.Join(pairs, " ")} {
		if checksum([]byte(output)) != want {
			t.Fatal(output)
		}
	}
	if checksum([]byte("Error: "+want)) != "" {
		t.Fatal("accepted malformed output")
	}
}
