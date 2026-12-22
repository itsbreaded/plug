package main

import (
	"bytes"
	"encoding/binary"
	"encoding/xml"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"unicode/utf16"
)

func TestWindowsBootTaskAccessDenied(t *testing.T) {
	s := Store{t.TempDir()}
	check(t, s.init())
	denied := errors.New("schtasks.exe: exit status 1. ERROR: Access is denied.")
	manager := supervisor{s, func(string, ...string) (string, error) { return "", denied }}
	err := manager.manage("register")
	if !errors.Is(err, denied) || !strings.Contains(err.Error(), "administrator") || !strings.Contains(err.Error(), "Remote") || !strings.Contains(err.Error(), "same account") {
		t.Fatalf("missing registration guidance or original error: %v", err)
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
			Command string `xml:"Actions>Exec>Command"`
			Args    string `xml:"Actions>Exec>Arguments"`
			Boot    bool   `xml:"Triggers>BootTrigger>Enabled"`
			Logon   string `xml:"Principals>Principal>LogonType"`
		}
		check(t, xml.Unmarshal([]byte(body), &task))
		if task.Command != s.path("bin", "scheduler.exe") || task.Args != "serve" || !task.Boot || task.Logon != "S4U" {
			t.Fatalf("wrong boot task: %+v", task)
		}
		return "", errors.New("malformed XML")
	}}
	err := manager.manage("register")
	if err == nil || !strings.Contains(err.Error(), "malformed XML") || strings.Contains(err.Error(), "administrator") {
		t.Fatalf("misleading error: %v", err)
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("temporary definition left behind")
	}
}
