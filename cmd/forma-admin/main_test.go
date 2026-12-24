package main

import (
	"bytes"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSnapshotWhileWALIsActive(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "live file #1.db")
	schema, err := os.ReadFile("../../schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	db, err := open(path, "rwc")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec("PRAGMA journal_mode=WAL;PRAGMA wal_autocheckpoint=0;" + string(schema)); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`
 INSERT INTO users(id,name,password,created) VALUES('u','owner',X'01','now');
 INSERT INTO projects(id,version,kind,status,updated) VALUES('p',1,'app','draft','now');
 INSERT INTO members(project,user_id,role) VALUES('p','u','owner');
 INSERT INTO revisions(project,version,title,status,document,design,author,via,note,created)
 VALUES('p',1,'Example','draft','version 1','{}','u','','init','now');
 INSERT INTO sessions(digest,user_id,expires) VALUES(X'00','u',9999999999);
 INSERT INTO tokens(id,digest,project,user_id,label,scope,expires,created)
 VALUES('t',X'01','p','u','test','read',9999999999,'now');
 INSERT INTO shares(id,digest,project,version,status,expires,created)
 VALUES('s',X'02','p',1,'draft',9999999999,'now');`); err != nil {
		t.Fatal(err)
	}
	if stat, err := os.Stat(path + "-wal"); err != nil || stat.Size() == 0 {
		t.Fatal("source not in WAL mode")
	}
	writer, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer writer.Rollback()
	if _, err := writer.Exec("UPDATE revisions SET document='uncommitted'"); err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if err := backup(path, &buf); err != nil {
		t.Fatal(err)
	}
	out := filepath.Join(dir, "restored.db")
	if err := restore(bytes.NewReader(buf.Bytes()), out); err != nil {
		t.Fatal(err)
	}
	if err := restore(bytes.NewReader(buf.Bytes()), out); err == nil {
		t.Fatal("accepted overwrite of existing db")
	}
	copy, err := open(out, "ro")
	if err != nil {
		t.Fatal(err)
	}
	defer copy.Close()
	var doc string
	if err := copy.QueryRow("SELECT document FROM revisions WHERE project='p'").Scan(&doc); err != nil || doc != "version 1" {
		t.Fatalf("expected committed snapshot, received %q %v", doc, err)
	}
	for _, table := range []string{"sessions", "shares", "tokens"} {
		var count int
		if err := copy.QueryRow("SELECT count(*) FROM " + table).Scan(&count); err != nil || count != 0 {
			t.Fatalf("credential revived %s", table)
		}
	}
	if err := writer.Rollback(); err != nil && err != sql.ErrTxDone {
		t.Fatal(err)
	}
	var count int
	if err := db.QueryRow("SELECT count(*) FROM sessions").Scan(&count); err != nil || count != 1 {
		t.Fatal("live data mutated")
	}
}

func TestRejectMalformedBackup(t *testing.T) {
	target := filepath.Join(t.TempDir(), "unused.db")
	if err := restore(bytes.NewBufferString("not a sqlite backup"), target); err == nil {
		t.Fatal("invalid backup accepted")
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("broken file published")
	}
	if err := backup(target, &bytes.Buffer{}); err == nil {
		t.Fatal("missing source created")
	}
	if _, err := os.Stat(target); !os.IsNotExist(err) {
		t.Fatal("missing source mutated")
	}
}

func TestPruneRequiresExistingV3Store(t *testing.T) {
	path := filepath.Join(t.TempDir(), "temporary only.db")
	t.Setenv("FORMA_DB", path)
	for _, args := range [][]string{{"prune-images"}, {"prune-images", "--apply"}, {"prune-images", "--apply", "unexpected"}, {"prune-images", "--force"}} {
		if err := run(args); err == nil {
			t.Fatalf("accepted %q against missing database", args)
		}
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("maintenance created a missing database")
	}
	schema, err := os.ReadFile("../../schema.sql")
	if err != nil {
		t.Fatal(err)
	}
	db, err := open(path, "rwc")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(string(schema)); err != nil {
		t.Fatal(err)
	}
	var output bytes.Buffer
	for _, version := range []string{"2", "3", "4"} {
		if _, err := db.Exec("PRAGMA user_version=" + version); err != nil {
			t.Fatal(err)
		}
		for _, apply := range []bool{false, true} {
			if err := pruneImages(path, apply, &output); err == nil {
				t.Fatalf("accepted missing extension tables, schema %s", version)
			}
		}
	}
	if output.Len() != 0 {
		t.Fatal("reported success after failed check", output.String())
	}
}

func TestHealthUsesPublicHost(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != "studio.example.test" || r.URL.Path != "/healthz" {
			http.Error(w, "forbidden", 403)
		}
	}))
	defer server.Close()
	t.Setenv("FORMA_ADDR", server.Listener.Addr().String())
	t.Setenv("FORMA_ORIGIN", "https://studio.example.test")
	if err := health(); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FORMA_ORIGIN", "https://invalid.example.test")
	if err := health(); err == nil {
		t.Fatal("ignored invalid origin")
	}
}
