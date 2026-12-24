package main

import (
	"database/sql"
	_ "embed"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"time"

	_ "github.com/mattn/go-sqlite3"
)

//go:embed schema.sql
var initialSchema string

// Writers take a reserved lock before checking permissions and reading the base
// revision. Readers use separate deferred, query-only connections under WAL.
type store struct {
	db               *sql.DB
	readers          *sql.DB
	secure           bool
	registrationCode string
	attempts         authLimiter
	hashing          chan struct{}
	updates          changeHub
	connectors       map[string][]connector
	outbound         chan struct{}
}

func openStore(path string, secure bool) (*store, error) {
	connections, err := readConnectors(os.Getenv("FORMA_CONNECTORS_FILE"))
	if err != nil {
		return nil, err
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(abs), 0700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(abs, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err := f.Close(); err != nil {
		return nil, err
	}
	dsn := (&url.URL{Scheme: "file", Path: abs}).String() + "?_foreign_keys=on&_busy_timeout=5000"
	db, err := sql.Open("sqlite3", dsn+"&_txlock=immediate&_journal_mode=WAL&_synchronous=FULL")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	readers, err := sql.Open("sqlite3", dsn+"&_query_only=on")
	if err != nil {
		db.Close()
		return nil, err
	}
	readers.SetMaxOpenConns(12)
	readers.SetMaxIdleConns(6)
	s := &store{db: db, connectors: connections, outbound: make(chan struct{}, 16), readers: readers, secure: secure,
		registrationCode: os.Getenv("FORMA_REGISTRATION_CODE"), hashing: make(chan struct{}, 4),
	}
	if err := readers.Ping(); err != nil {
		s.Close()
		return nil, err
	}
	return s, nil
}

func (s *store) Close() error {
	return errors.Join(s.readers.Close(), s.db.Close())
}

func migrate(db *sql.DB) error {
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var v int
	if err := tx.QueryRow("PRAGMA user_version").Scan(&v); err != nil {
		return err
	}
	switch v {
	case 0:
		if _, err := tx.Exec(initialSchema); err != nil {
			return fmt.Errorf("install schema: %w", err)
		}
	case 1:
		if _, err := tx.Exec(`ALTER TABLE members ADD COLUMN archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1));
            PRAGMA user_version=2;`); err != nil {
			return fmt.Errorf("upgrade project archive: %w", err)
		}
	case 2, 3:
	default:
		return fmt.Errorf("unsupported Forma schema %d", v)
	}
	if _, err := tx.Exec(assetSchema + workflowSchema + canvasSchema + "PRAGMA user_version=3;"); err != nil {
		return fmt.Errorf("install project extensions: %w", err)
	}
	if err := ensureLiveSchema(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func timestamp() string { return time.Now().UTC().Format("2006-01-02T15:04:05.000Z") }
