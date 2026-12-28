package main

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"image/jpeg"
	"io"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

type Job struct {
	Enabled bool
	Ticket  string
	No      int64
	Expires time.Time
	Docs    []Doc
}

func mark(c Config, ticket, action string) bool {
	var reply struct{ OK bool }
	err := call(c, "job", map[string]string{"action": action, "ticket": ticket}, &reply)
	return err == nil && reply.OK
}
func cleanup() {
	files, _ := filepath.Glob(filepath.Join(home, "job-*.pdf"))
	for _, file := range files {
		os.Remove(file)
	}
}
func plan(c Config, j Job, available []string) bool {
	if len(j.Docs) < 1 || len(j.Docs) > 10 || time.Until(j.Expires) <= 0 {
		return false
	}
	pages := 0
	for _, d := range j.Docs {
		if d.Copies < 1 || d.Copies > 100 || d.PageFrom < 1 || d.PageTo > 2000 || d.Pages < 1 || d.Pages > 2000 || d.PageTo-d.PageFrom+1 != d.Pages {
			return false
		}
		if d.Type != "application/pdf" && d.Type != "image/jpeg" || d.Bind != "" && d.Bind != "none" {
			return false
		}
		pages += d.Pages * d.Copies
		if pages > c.Limit || route(c, d) == "" || !slices.Contains(available, route(c, d)) {
			return false
		}
	}
	return true
}

// Wrap browser-normalized RGB JPEGs in a single-page PDF for both print drivers.
func photo(b []byte) ([]byte, error) {
	meta, e := jpeg.DecodeConfig(bytes.NewReader(b))
	if e != nil || meta.Width < 1 || meta.Height < 1 || meta.Width*meta.Height > 60000000 {
		return nil, errors.New("unsupported JPEG")
	}
	var out bytes.Buffer
	fmt.Fprint(&out, "%PDF-1.4\n")
	offsets := []int{}
	obj := func(n int) { offsets = append(offsets, out.Len()); fmt.Fprintf(&out, "%d 0 obj\n", n) }
	obj(1)
	fmt.Fprint(&out, "<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
	obj(2)
	fmt.Fprint(&out, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n")
	w, h := meta.Width, meta.Height
	obj(3)
	fmt.Fprintf(&out, "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 %d %d] /Resources << /XObject << /Im 4 0 R >> >> /Contents 5 0 R >>\nendobj\n", w, h)
	obj(4)
	fmt.Fprintf(&out, "<< /Type /XObject /Subtype /Image /Width %d /Height %d /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length %d >>\nstream\n", w, h, len(b))
	out.Write(b)
	fmt.Fprint(&out, "\nendstream\nendobj\n")
	draw := fmt.Sprintf("q %d 0 0 %d 0 0 cm /Im Do Q", w, h)
	obj(5)
	fmt.Fprintf(&out, "<< /Length %d >>\nstream\n%s\nendstream\nendobj\n", len(draw), draw)
	x := out.Len()
	fmt.Fprint(&out, "xref\n0 6\n0000000000 65535 f \n")
	for _, off := range offsets {
		fmt.Fprintf(&out, "%010d 00000 n \n", off)
	}
	fmt.Fprintf(&out, "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n", x)
	return out.Bytes(), nil
}
func fetch(d Doc) (string, error) {
	u, e := url.Parse(d.URL)
	if e != nil || u.Scheme != "https" || !strings.HasSuffix(u.Hostname(), ".supabase.co") || u.User != nil || !strings.HasPrefix(u.Path, "/storage/v1/object/sign/prints/") {
		return "", errors.New("invalid storage URL")
	}
	r, e := client.Get(d.URL)
	if e != nil {
		return "", e
	}
	defer r.Body.Close()
	data, e := io.ReadAll(io.LimitReader(r.Body, 25000001))
	if e != nil || r.StatusCode != 200 || len(data) > 25000000 {
		return "", errors.New("download failed")
	}
	if d.Type == "image/jpeg" {
		data, e = photo(data)
		if e != nil {
			return "", e
		}
	}
	if !bytes.HasPrefix(data, []byte("%PDF-")) {
		return "", errors.New("invalid file")
	}
	f, e := os.CreateTemp(home, "job-*.pdf")
	if e != nil {
		return "", e
	}
	_, e = f.Write(data)
	err := f.Close()
	if err != nil || e != nil {
		os.Remove(f.Name())
		return "", errors.New("disk full")
	}
	return f.Name(), nil
}

var enginePath = engine
var lastCheck time.Time
var installed []string

func cycle(c Config) {
	cleanup()
	if c.Token == "" {
		return
	}
	if time.Since(lastCheck) > 40*time.Second {
		installed = printers()
		lastCheck = time.Now()
	}
	binary := enginePath()
	ready := binary != "" && c.BW != "" && slices.Contains(installed, c.BW)
	var j Job
	if err := call(c, "job", map[string]any{"action": "poll", "ready": ready}, &j); err != nil {
		report(err.Error())
		return
	}
	if !ready {
		report("Select an available printer and check the print engine.")
		return
	}
	if !j.Enabled {
		report("Connected · AutoPrint paused")
		return
	}
	if j.Ticket == "" {
		report("Connected · Listening for paid orders")
		return
	}
	report(fmt.Sprintf("Preparing order #%d", j.No))
	defer cleanup()
	review := func() {
		cleanup()
		report(fmt.Sprintf("Check order #%d manually before retrying.", j.No))
		mark(c, j.Ticket, "review")
	}
	if !plan(c, j, installed) {
		review()
		return
	}
	paths := []string{}
	for _, d := range j.Docs {
		if time.Until(j.Expires) <= 0 {
			review()
			return
		}
		path, e := fetch(d)
		if e != nil {
			review()
			return
		}
		paths = append(paths, path)
	}
	if !mark(c, j.Ticket, "start") {
		review()
		return
	}
	deadline := minTime(j.Expires, time.Now().Add(210*time.Second))
	for i, d := range j.Docs {
		if time.Until(j.Expires) <= 0 {
			review()
			return
		}
		ctx, cancel := context.WithDeadline(context.Background(), minTime(deadline, time.Now().Add(90*time.Second)))
		cmd := exec.CommandContext(ctx, binary, args(win, d, route(c, d), paths[i])...)
		hide(cmd)
		err := cmd.Run()
		cancel()
		os.Remove(paths[i])
		if err != nil {
			review()
			return
		}
	}
	cleanup()
	for i := 0; i < 3; i++ {
		if mark(c, j.Ticket, "submitted") {
			report(fmt.Sprintf("Order #%d sent. Check paper output.", j.No))
			return
		}
	}
	report("Printer submission uncertain. Check the spooler before reprinting.")
}
func minTime(a, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}
