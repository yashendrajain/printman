package main

import (
	"bytes"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

func engine() string {
	if win {
		for _, base := range []string{os.Getenv("ProgramFiles"), os.Getenv("LOCALAPPDATA"), os.Getenv("ProgramFiles(x86)")} {
			if !filepath.IsAbs(base) {
				continue
			}
			p := filepath.Join(base, "SumatraPDF", "SumatraPDF.exe")
			if _, e := os.Stat(p); e == nil {
				return p
			}
		}
	} else if _, e := os.Stat("/usr/bin/lp"); e == nil {
		return "/usr/bin/lp"
	}
	return ""
}
func printers() []string {
	var result []string
	if win {
		command := "[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; $p=@(Get-Printer | Where-Object { $_.PrinterStatus -notmatch 'Offline|Error|Paused' -and $_.PortName -notmatch '^(FILE:|PORTPROMPT:)' } | Select-Object -ExpandProperty Name); ConvertTo-Json -InputObject $p -Compress"
		text, e := program(filepath.Join(os.Getenv("SystemRoot"), "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", command)
		if e == nil {
			json.Unmarshal([]byte(strings.TrimSpace(text)), &result)
		}
	} else {
		text, e := program("/usr/bin/env", "LC_ALL=C", "/usr/bin/lpstat", "-p")
		if e == nil {
			for _, line := range strings.Split(text, "\n") {
				parts := strings.Fields(line)
				if len(parts) > 2 && parts[0] == "printer" && !strings.Contains(line, "disabled") {
					result = append(result, parts[1])
				}
			}
		}
	}
	return slices.DeleteFunc(result, func(n string) bool {
		n = strings.ToLower(n)
		return n == "" || strings.HasPrefix(n, "-") || strings.Contains(n, "pdf") || strings.Contains(n, "xps") || strings.Contains(n, "onenote") || n == "fax"
	})
}
func startup(on bool) error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	if win {
		k := "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run"
		reg := filepath.Join(os.Getenv("SystemRoot"), "System32", "reg.exe")
		if on {
			_, e = program(reg, "add", k, "/v", "PrintmanConnect", "/t", "REG_SZ", "/d", string(rune(34))+exe+string(rune(34))+" --background", "/f")
			return e
		}
		if _, err := program(reg, "query", k, "/v", "PrintmanConnect"); err == nil {
			_, e = program(reg, "delete", k, "/v", "PrintmanConnect", "/f")
		}
		return e
	}
	base, e := os.UserHomeDir()
	if e != nil {
		return e
	}
	dir := filepath.Join(base, "Library", "LaunchAgents")
	file := filepath.Join(dir, "com.printman.connect.plist")
	if !on {
		e = os.Remove(file)
		if os.IsNotExist(e) {
			return nil
		}
		return e
	}
	if e = os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	var path bytes.Buffer
	xml.EscapeText(&path, []byte(exe))
	return os.WriteFile(file, []byte(fmt.Sprintf("<plist version=\"1.0\"><dict><key>Label</key><string>com.printman.connect</string><key>ProgramArguments</key><array><string>%s</string><string>--background</string></array><key>RunAtLoad</key><true/></dict></plist>", path.String())), 0600)
}

type Doc struct {
	Color, Duplex, Land             bool
	Type, URL, Size, Bind           string
	PageFrom, PageTo, Pages, Copies int
}

func route(c Config, d Doc) string {
	if d.Duplex && !c.Duplex {
		return ""
	}
	if d.Size == "A3" && !d.Color {
		return c.Large
	}
	if d.Size != "A4" {
		return ""
	}
	if d.Color {
		return c.Color
	}
	return c.BW
}
func args(windows bool, d Doc, printer, file string) []string {
	col, mode, side, duplex := "monochrome", "Gray", "one-sided", "simplex"
	if d.Color {
		col = "color"
		mode = "Color"
	}
	if d.Duplex {
		side = "two-sided-long-edge"
		duplex = "duplexlong"
		if d.Land {
			side = "two-sided-short-edge"
			duplex = "duplexshort"
		}
	}
	pages := fmt.Sprintf("%d-%d", d.PageFrom, d.PageTo)
	if windows {
		dir := "portrait"
		if d.Land {
			dir = "landscape"
		}
		return []string{"-silent", "-print-to", printer, "-print-settings", strings.Join([]string{"ignore-pdf-print-settings", pages, strconv.Itoa(d.Copies) + "x", "collate", dir, "fit", col, duplex, "paper=" + d.Size}, ","), file}
	}
	a := []string{"-d", printer, "-n", strconv.Itoa(d.Copies), "-t", "Printman", "-o", "Collate=True", "-o", "fit-to-page", "-o", "media=" + d.Size, "-o", "sides=" + side, "-o", "ColorModel=" + mode, "-o", "print-color-mode=" + col, "-o", "page-ranges=" + pages}
	if d.Land {
		a = append(a, "-o", "landscape")
	}
	return append(a, file)
}
