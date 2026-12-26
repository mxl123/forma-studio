package main

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

func env(key, fallback string) string {
	if s := os.Getenv(key); s != "" {
		return s
	}
	return fallback
}

func router(s *store, origin *url.URL, site fs.FS) http.Handler {
	api := s.api()
	mux := http.NewServeMux()
	mux.Handle("/api/", api)
	mux.HandleFunc("GET /api/config", func(w http.ResponseWriter, r *http.Request) {
		u, err := s.dispatch(r, "", false, func(q *request) (any, error) { return q.user, nil })
		if errors.Is(err, noSession) {
			err = nil
		}
		respond(w, map[string]any{"registrationCode": s.registrationCode != "", "user": u, "canvasReferences": true, "canvasLayerPatches": true}, err)
	})
	mux.Handle("/mcp", mcpHandler(s, api))
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()
		if s.readers.PingContext(ctx) != nil {
			http.Error(w, "unavailable", 503)
			return
		}
		fmt.Fprintln(w, "ok")
	})
	files := http.FileServerFS(site)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "method not allowed", 405)
			return
		}
		if r.URL.Path != "/" && strings.HasSuffix(r.URL.Path, "/") {
			http.NotFound(w, r)
			return
		}
		// Keep install metadata usable on systems without a .webmanifest MIME entry.
		if r.URL.Path == "/manifest.webmanifest" {
			w.Header().Set("Content-Type", "application/manifest+json")
		}
		if strings.HasPrefix(r.URL.Path, "/assets/") {
			w.Header().Set("Cache-Control", "public,max-age=31536000,immutable")
		}
		files.ServeHTTP(w, r)
	})
	return guarded(mux, origin)
}

func guarded(h http.Handler, origin *url.URL) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hdr := w.Header()
		hdr.Set("X-Content-Type-Options", "nosniff")
		hdr.Set("X-Frame-Options", "DENY")
		hdr.Set("Referrer-Policy", "no-referrer")
		hdr.Set("Cross-Origin-Resource-Policy", "same-origin")
		hdr.Set("Permissions-Policy", "camera=(), microphone=(), geolocation=()")
		hdr.Set("Cache-Control", "no-store")
		hdr.Set("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; connect-src 'self'")
		if s := r.Header.Get("Origin"); (s != "" && s != origin.String()) || !strings.EqualFold(r.Host, origin.Host) || r.Header.Get("Sec-Fetch-Site") == "cross-site" && r.Method != "GET" {
			respond(w, nil, forbidden)
			return
		}
		if r.URL.Path != "/mcp" && r.Header.Get("Authorization") != "" {
			respond(w, nil, forbidden)
			return
		}
		if r.Method == "POST" || r.Method == "PUT" || r.Method == "DELETE" {
			if content, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); content != "application/json" && r.Method != "DELETE" {
				respond(w, nil, &problem{415, "请使用 application/json"})
				return
			}
			if r.URL.Path != "/mcp" && r.Header.Get("Origin") == "" && r.Header.Get("Sec-Fetch-Site") != "same-origin" {
				respond(w, nil, forbidden)
				return
			}
		}
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		h.ServeHTTP(w, r)
	})
}

func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSuffix(strings.TrimSpace(host), "."))
	if h == "localhost" {
		return true
	}
	addr, err := netip.ParseAddr(h)
	return err == nil && addr.Unmap().IsLoopback()
}

func isLocalNetworkHost(host string) bool {
	if isLoopbackHost(host) {
		return true
	}
	addr, err := netip.ParseAddr(strings.TrimSuffix(strings.TrimSpace(host), "."))
	if err != nil {
		return false
	}
	addr = addr.Unmap()
	return addr.IsPrivate() || addr.IsLinkLocalUnicast()
}

func parseOrigin(raw string) (*url.URL, error) {
	origin, err := url.Parse(raw)
	if err != nil || origin.Host == "" || origin.User != nil || origin.Path != "" || origin.RawQuery != "" || origin.Fragment != "" || origin.ForceQuery {
		return nil, errors.New("invalid FORMA_ORIGIN (must be an origin without trailing slash)")
	}
	secure := origin.Scheme == "https"
	if !secure && (origin.Scheme != "http" || !isLocalNetworkHost(origin.Hostname())) {
		return nil, errors.New("HTTP origin only supports loopback or private LAN addresses; other origins require HTTPS at a reverse proxy")
	}
	return origin, nil
}

func defaultListenAddr(origin *url.URL) string {
	if origin.Scheme == "http" && !isLoopbackHost(origin.Hostname()) {
		port := origin.Port()
		if port == "" {
			port = "80"
		}
		return net.JoinHostPort("0.0.0.0", port)
	}
	return "127.0.0.1:7821"
}

func serve() error {
	origin, err := parseOrigin(env("FORMA_ORIGIN", "http://127.0.0.1:7821"))
	if err != nil {
		return err
	}
	addr := env("FORMA_ADDR", defaultListenAddr(origin))
	secure := origin.Scheme == "https"
	if secure && len(os.Getenv("FORMA_REGISTRATION_CODE")) < 16 {
		return errors.New("set FORMA_REGISTRATION_CODE (at least 16 bytes) for private registration")
	}
	s, err := openStore(env("FORMA_DB", "data/forma.db"), secure)
	if err != nil {
		return err
	}
	defer s.Close()
	site, err := siteFS()
	if err != nil {
		return err
	}
	if _, err := fs.Stat(site, "index.html"); err != nil {
		return errors.New("web assets missing: run make build")
	}
	server := &http.Server{Addr: addr, Handler: router(s, origin, site), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 60 * time.Second, IdleTimeout: 75 * time.Second, MaxHeaderBytes: 32768}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	s.updates.shuttingDown = ctx.Done()
	result := make(chan error, 1)
	go func() { slog.Info("Forma Studio", "origin", origin, "addr", addr); result <- server.ListenAndServe() }()
	select {
	case err := <-result:
		return err
	case <-ctx.Done():
		wait, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		return server.Shutdown(wait)
	}
}

func main() {
	if err := serve(); err != nil {
		slog.Error("Forma Studio", "error", err)
		os.Exit(1)
	}
}
