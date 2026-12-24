// Command forma-admin provides a local health probe, backup and restore,
// and explicit maintenance of abandoned uploads for Forma deployments.
package main

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"time"

	"github.com/mattn/go-sqlite3"
)

func env(key, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return fallback
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(args []string) error {
	switch {
	case len(args) == 1 && args[0] == "health":
		return health()
	case len(args) == 1 && args[0] == "backup":
		if info, err := os.Stdout.Stat(); err != nil || info.Mode()&os.ModeCharDevice != 0 {
			return errors.New("redirect backup output to a protected file")
		}
		return backup(env("FORMA_DB", "data/forma.db"), os.Stdout)
	case len(args) == 2 && args[0] == "restore":
		return restore(os.Stdin, args[1])
	case len(args) == 1 && args[0] == "prune-images":
		return pruneImages(env("FORMA_DB", "data/forma.db"), false, os.Stdout)
	case len(args) == 2 && args[0] == "prune-images" && args[1] == "--apply":
		return pruneImages(env("FORMA_DB", "data/forma.db"), true, os.Stdout)
	}
	return errors.New("usage: forma-admin health | backup > file.db | restore NEW_PATH < file.db | prune-images [--apply]")
}

func health() error {
	origin, err := url.Parse(env("FORMA_ORIGIN", "http://127.0.0.1:7821"))
	if err != nil || origin.Host == "" {
		return errors.New("invalid FORMA_ORIGIN")
	}
	host, port, err := net.SplitHostPort(env("FORMA_ADDR", "127.0.0.1:7821"))
	if err != nil {
		return err
	}
	if host == "" || host == "0.0.0.0" || host == "::" {
		host = "127.0.0.1"
	}
	req, err := http.NewRequest(http.MethodGet, "http://"+net.JoinHostPort(host, port)+"/healthz", nil)
	if err != nil {
		return err
	}
	req.Host = origin.Host
	client := http.Client{Timeout: 4 * time.Second, Transport: &http.Transport{}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("health probe returned %d", resp.StatusCode)
	}
	return nil
}

func open(path, mode string) (*sql.DB, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	uri := (&url.URL{Scheme: "file", Path: abs}).String()
	dsn := uri + "?mode=" + mode + "&_busy_timeout=5000&_foreign_keys=on&_synchronous=FULL"
	if mode == "rw" {
		dsn += "&_txlock=immediate"
	}
	db, err := sql.Open("sqlite3", dsn)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	return db, nil
}

// Hold one read snapshot so concurrent commits cannot restart the incremental
// copy. SQLite includes committed pages that still live only in the WAL.
func snapshot(src, dst *sql.DB) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	from, err := src.Conn(ctx)
	if err != nil {
		return err
	}
	defer from.Close()
	to, err := dst.Conn(ctx)
	if err != nil {
		return err
	}
	defer to.Close()
	tx, err := from.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	return from.Raw(func(rawSrc any) error {
		return to.Raw(func(rawDst any) error {
			b, err := rawDst.(*sqlite3.SQLiteConn).Backup("main", rawSrc.(*sqlite3.SQLiteConn), "main")
			if err != nil {
				return err
			}
			for {
				done, err := b.Step(1024)
				if err != nil {
					return errors.Join(err, b.Finish())
				}
				if done {
					return b.Finish()
				}
				if ctx.Err() != nil {
					return errors.Join(ctx.Err(), b.Finish())
				}
				time.Sleep(time.Millisecond)
			}
		})
	})
}

func check(db interface{ QueryRow(string, ...any) *sql.Row }) error {
	var version int
	if err := db.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version < 1 || version > 3 {
		return fmt.Errorf("unsupported schema version %d", version)
	}
	var tables int
	err := db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN
 ('users','sessions','projects','members','revisions','threads','posts','shares','tokens','events')`).Scan(&tables)
	if err != nil {
		return err
	}
	if tables != 10 {
		return errors.New("missing Forma tables")
	}
	if version == 3 {
		err := db.QueryRow(`SELECT count(*) FROM sqlite_schema WHERE type='table' AND name IN
 ('images','revision_images','canvas_drafts','live_documents','live_edits','review_tasks','review_history')`).Scan(&tables)
		if err != nil {
			return err
		}
		if tables != 7 {
			return errors.New("missing Forma v3 tables")
		}
	}
	var result string
	if err := db.QueryRow("PRAGMA integrity_check").Scan(&result); err != nil {
		return err
	}
	if result != "ok" {
		return errors.New("SQLite integrity check failed")
	}
	var invalid bool
	if err := db.QueryRow("SELECT EXISTS(SELECT 1 FROM pragma_foreign_key_check)").Scan(&invalid); err != nil {
		return err
	}
	if invalid {
		return errors.New("foreign key check failed")
	}
	return nil
}

func discard(path string) {
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		os.Remove(path + suffix)
	}
}

func backup(path string, output io.Writer) error {
	src, err := open(path, "ro")
	if err != nil {
		return err
	}
	defer src.Close()
	temp, err := os.CreateTemp(filepath.Dir(path), ".forma-backup-*")
	if err != nil {
		return err
	}
	defer discard(temp.Name())
	if err := temp.Close(); err != nil {
		return err
	}
	dst, err := open(temp.Name(), "rw")
	if err != nil {
		return err
	}
	defer dst.Close()
	if err := snapshot(src, dst); err != nil {
		return err
	}
	if err := check(dst); err != nil {
		return err
	}
	if err := dst.Close(); err != nil {
		return err
	}
	file, err := os.Open(temp.Name())
	if err != nil {
		return err
	}
	defer file.Close()
	_, err = io.Copy(output, file)
	return err
}

func restore(input io.Reader, target string) error {
	// Never combine a new main file with sidecars left by another database.
	for _, suffix := range []string{"", "-wal", "-shm", "-journal"} {
		if _, err := os.Lstat(target + suffix); !os.IsNotExist(err) {
			return errors.New("restore requires an unused filename in a writable directory")
		}
	}
	f, err := os.CreateTemp(filepath.Dir(target), ".forma-restore-*")
	if err != nil {
		return err
	}
	defer discard(f.Name())
	if _, err := io.Copy(f, input); err != nil {
		f.Close()
		return err
	}
	if err := f.Sync(); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	db, err := open(f.Name(), "rw")
	if err != nil {
		return err
	}
	defer db.Close()
	if err := check(db); err != nil {
		return err
	}
	// A restored snapshot must not bring previously revoked credentials online.
	if _, err := db.Exec(`PRAGMA journal_mode=DELETE; BEGIN IMMEDIATE;
   DELETE FROM sessions; DELETE FROM shares; DELETE FROM tokens; COMMIT;`); err != nil {
		return err
	}
	if err := check(db); err != nil {
		return err
	}
	if err := db.Close(); err != nil {
		return err
	}
	return os.Link(f.Name(), target)
}
