package main

import (
	"bytes"
	"context"
	"crypto/rand"
	_ "embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html/template"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"time"
)

//go:embed panel.html
var page string
var ui = template.Must(template.New("panel").Parse(page))
var win = runtime.GOOS == "windows"

type Config struct {
	Server, Token, Name, BW, Color, Large string
	Duplex, Startup                       bool
	Limit                                 int
}
type State struct {
	Config
	Message         string
	Printers        []string
	Windows, Engine bool
}

var mu sync.Mutex
var cfg = Config{Limit: 50}
var home, notice string
var client = &http.Client{Timeout: 30 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func snapshot() Config { mu.Lock(); defer mu.Unlock(); return cfg }
func report(s string)  { mu.Lock(); notice = s; mu.Unlock() }
func save(c Config) error {
	mu.Lock()
	defer mu.Unlock()
	b, _ := json.Marshal(c)
	path := filepath.Join(home, "settings.json")
	if err := os.WriteFile(path+".tmp", b, 0600); err != nil {
		return err
	}
	if err := os.Rename(path+".tmp", path); err != nil {
		return err
	}
	cfg = c
	return nil
}
func call(c Config, path string, body any, out any) error {
	data, _ := json.Marshal(body)
	req, e := http.NewRequest("POST", c.Server+"/api/connect/"+path, bytes.NewReader(data))
	if e != nil {
		return e
	}
	req.Header.Set("Content-Type", "application/json")
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	res, e := client.Do(req)
	if e != nil {
		return errors.New("Connection failed. Check the website and internet.")
	}
	defer res.Body.Close()
	if res.StatusCode == 401 || res.StatusCode == 403 {
		return errors.New("Pair again using a new link from Settings.")
	}
	if res.StatusCode != 200 {
		return fmt.Errorf("Server returned %d. Check the deployment.", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out)
}
func pair(link string, c Config) (Config, error) {
	u, e := url.Parse(strings.TrimSpace(link))
	if e != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || (u.Path != "" && u.Path != "/") || len(u.Fragment) != 64 {
		return c, errors.New("Paste the full HTTPS pairing link.")
	}
	c.Server = "https://" + u.Host
	c.Token = ""
	var answer struct{ Token, Name string }
	e = call(c, "pair", map[string]string{"code": u.Fragment, "platform": runtime.GOOS}, &answer)
	if e != nil {
		return c, e
	}
	if len(answer.Token) != 64 {
		return c, errors.New("Invalid response")
	}
	c.Token = answer.Token
	c.Name = answer.Name
	return c, nil
}
func program(name string, args ...string) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, name, args...)
	hide(cmd)
	out, e := cmd.Output()
	return string(out), e
}
func open(url string) {
	if win {
		program(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", url)
	} else {
		program("/usr/bin/open", url)
	}
}
func change(r *http.Request) error {
	c := snapshot()
	switch r.FormValue("action") {
	case "stop":
		stopping = true
		go func() { time.Sleep(time.Second); os.Exit(0) }()
		return nil
	case "pair":
		next, e := pair(r.FormValue("link"), c)
		if e != nil {
			return e
		}
		c = next
		c.BW = ""
		c.Color = ""
		c.Large = ""
		c.Duplex = false
	case "save":
		c.BW = r.FormValue("bw")
		c.Color = r.FormValue("color")
		c.Large = r.FormValue("large")
		c.Duplex = r.FormValue("duplex") == "on"
		c.Startup = r.FormValue("startup") == "on"
		c.Limit = 0
		fmt.Sscan(r.FormValue("limit"), &c.Limit)
		if c.Limit < 1 || c.Limit > 500 || c.BW == "" {
			return errors.New("Choose a printer and a limit of 1 to 500 pages.")
		}
		lastCheck = time.Time{}
		if e := startup(c.Startup); e != nil {
			return errors.New("Could not update login settings. Check permissions.")
		}
	default:
		return errors.New("Unknown action")
	}
	return save(c)
}

var work sync.Mutex
var stopping bool

func main() {
	base, e := os.UserConfigDir()
	if win && os.Getenv("LOCALAPPDATA") != "" {
		base = os.Getenv("LOCALAPPDATA")
		e = nil
	}
	if e != nil {
		return
	}
	home = filepath.Join(base, "Printman Connect")
	if os.MkdirAll(home, 0700) != nil {
		return
	}
	addr := "127.0.0.1:48762"
	ln, e := net.Listen("tcp", addr)
	if e != nil {
		if len(os.Args) == 1 || os.Args[1] != "--background" {
			open("http://" + addr + "/")
		}
		return
	}
	b, _ := os.ReadFile(filepath.Join(home, "settings.json"))
	json.Unmarshal(b, &cfg)
	cleanup()
	key := make([]byte, 32)
	if _, e = rand.Read(key); e != nil {
		return
	}
	csrf := hex.EncodeToString(key)
	handler := func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr || r.URL.Path != "/" {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
		if r.Method == "POST" {
			r.Body = http.MaxBytesReader(w, r.Body, 8192)
			if r.Header.Get("Origin") != "http://"+addr || r.PostFormValue("csrf") != csrf {
				http.Error(w, "Refresh Connect.", 403)
				return
			}
			if !work.TryLock() {
				http.Error(w, "A print job is in progress. Go back and retry shortly.", 409)
				return
			}
			defer work.Unlock()
			if e := change(r); e != nil {
				http.Error(w, e.Error()+" Go back to retry.", 400)
				return
			}
			if r.FormValue("action") == "stop" {
				fmt.Fprint(w, "Printman Connect stopped. Close this tab.")
				return
			}
			report("Saved. Check connection in Printman Settings.")
			http.Redirect(w, r, "/", 303)
			return
		}
		mu.Lock()
		s := State{Config: cfg, Message: notice, Windows: win}
		mu.Unlock()
		s.Printers = printers()
		s.Engine = engine() != ""
		s.Token = ""
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		ui.Execute(w, struct {
			State
			CSRF   string
			Paired bool
		}{s, csrf, s.Server != ""})
	}
	go func() {
		for {
			work.Lock()
			if !stopping {
				cycle(snapshot())
			}
			work.Unlock()
			time.Sleep(6 * time.Second)
		}
	}()
	if len(os.Args) == 1 || os.Args[1] != "--background" {
		go open("http://" + addr + "/")
	}
	srv := http.Server{Handler: http.HandlerFunc(handler), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 12 * time.Second, WriteTimeout: 60 * time.Second}
	srv.Serve(ln)
}
