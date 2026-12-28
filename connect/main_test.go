package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/jpeg"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func TestRouting(t *testing.T) {
	c := Config{BW: "Mono", Large: "Wide", Color: "Colour", Limit: 10, Duplex: true}
	d := Doc{Size: "A4", Pages: 3, PageFrom: 2, PageTo: 4, Copies: 2, Duplex: true, Type: "application/pdf"}
	j := Job{Expires: time.Now().Add(time.Minute), Docs: []Doc{d}}
	if !plan(c, j, []string{"Mono"}) {
		t.Fatal("valid order held")
	}
	if !slices.Contains(args(false, d, "Mono", "f"), "page-ranges=2-4") || !strings.Contains(strings.Join(args(true, d, "Mono", "f"), ","), "2-4,2x,collate,portrait,fit,monochrome,duplexlong,paper=A4") {
		t.Fatal("wrong print settings")
	}
	j.Docs = append(j.Docs, d)
	if plan(c, j, []string{"Mono"}) {
		t.Fatal("limit bypass")
	}
	d.Color = true
	if route(c, d) != "Colour" {
		t.Fatal("wrong colour printer")
	}
	d.Size = "A3"
	if route(c, d) != "" {
		t.Fatal("unsupported route")
	}
	d.Color = false
	if route(c, d) != "Wide" {
		t.Fatal("wrong A3")
	}
	c.Duplex = false
	if route(c, d) != "" {
		t.Fatal("duplex unsupported")
	}
}
func TestPhoto(t *testing.T) {
	var b bytes.Buffer
	jpeg.Encode(&b, image.NewRGBA(image.Rect(0, 0, 64, 38)), nil)
	out, e := photo(b.Bytes())
	if e != nil || !bytes.Contains(out, []byte("xref")) || !bytes.Contains(out, b.Bytes()) {
		t.Fatal("bad pdf")
	}
}
func TestPanel(t *testing.T) {
	var b bytes.Buffer
	if e := ui.Execute(&b, struct {
		State
		CSRF   string
		Paired bool
	}{State{Config: Config{BW: "Shop"}, Printers: []string{"Shop"}}, "test", true}); e != nil || !strings.Contains(b.String(), "selected") {
		t.Fatal(e)
	}
}

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestPrintCycle(t *testing.T) {
	oldClient := client
	defer func() { client = oldClient }()
	home = t.TempDir()
	var events []string
	client = &http.Client{Transport: fakeTransport(func(r *http.Request) (*http.Response, error) {
		var data []byte
		if r.Method == "GET" {
			if r.Header.Get("Authorization") != "" {
				t.Fatal("leaked credential")
			}
			data = []byte("%PDF-1.4\n")
		} else {
			var req struct{ Action string }
			json.NewDecoder(r.Body).Decode(&req)
			events = append(events, req.Action)
			if req.Action == "poll" {
				data, _ = json.Marshal(Job{Enabled: true, Ticket: "ticket", No: 1, Expires: time.Now().Add(time.Minute), Docs: []Doc{{Type: "application/pdf", PageFrom: 1, PageTo: 1, Pages: 1, Copies: 1, Size: "A4", URL: "https://test.supabase.co/storage/v1/object/sign/prints/123"}}})
			} else {
				data = []byte("{\"ok\":true}")
			}
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
	})}
	fake := filepath.Join(home, "printer")
	if e := os.WriteFile(fake, []byte("#!/bin/sh\necho job >> \""+filepath.Join(home, "log")+"\"\n"), 0700); e != nil {
		t.Fatal(e)
	}
	enginePath = func() string { return fake }
	defer func() { enginePath = engine }()
	installed = []string{"Printer"}
	lastCheck = time.Now()
	cycle(Config{Server: "https://printman.example", Token: "TEST", BW: "Printer", Limit: 40})
	if fmt.Sprint(events) != "[poll start submitted]" {
		t.Fatal(events)
	}
	if files, _ := filepath.Glob(filepath.Join(home, "job-*.pdf")); len(files) != 0 {
		t.Fatal("temporary file remains")
	}
	log, _ := os.ReadFile(filepath.Join(home, "log"))
	if string(log) != "job\n" {
		t.Fatal("print process count")
	}
}
