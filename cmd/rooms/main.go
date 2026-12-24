// Command rooms is a separate, local reservation service used by the
// interactive example. It never reads the Forma database.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"database/sql"
	"encoding/base32"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	_ "github.com/mattn/go-sqlite3"
)

var identity = regexp.MustCompile("^[A-Za-z0-9_-]{1,64}$")
var shanghai = time.FixedZone("UTC+8", 8*3600)

type rooms struct {
	db  *sql.DB
	key string
	now func() time.Time
}
type reservation struct {
	Code      string `json:"code"`
	Date      string `json:"date"`
	Slot      int    `json:"slot"`
	Seats     int    `json:"seats"`
	Topic     string `json:"topic"`
	Available bool   `json:"available"`
	Mine      bool   `json:"mine"`
}

func openRooms(path, key string) (*rooms, error) {
	if len(key) < 24 || strings.ContainsAny(key, " \t\r\n") {
		return nil, errors.New("set FORMA_SECRET_ROOMS to a random token of at least 24 characters")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	if err = os.MkdirAll(filepath.Dir(abs), 0700); err != nil {
		return nil, err
	}
	file, err := os.OpenFile(abs, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	if err = file.Close(); err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite3", (&url.URL{Scheme: "file", Path: abs}).String()+"?_busy_timeout=3000&_journal_mode=WAL&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(4)
	_, err = db.Exec(`CREATE TABLE IF NOT EXISTS bookings (
  code TEXT PRIMARY KEY,project TEXT NOT NULL,actor TEXT NOT NULL,
  day TEXT NOT NULL,slot INTEGER NOT NULL CHECK(slot IN (10,14,16)),
  seats INTEGER NOT NULL CHECK(seats BETWEEN 2 AND 6),
  topic TEXT NOT NULL,canceled INTEGER NOT NULL DEFAULT 0);
 CREATE UNIQUE INDEX IF NOT EXISTS active_slot ON bookings(project,day,slot) WHERE canceled=0;`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &rooms{db: db, key: key, now: time.Now}, nil
}
func reply(w http.ResponseWriter, status int, data any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(data)
}
func failure(w http.ResponseWriter, status int) { reply(w, status, map[string]int{"status": status}) }
func payload(r *http.Request, dst any) bool {
	d := json.NewDecoder(io.LimitReader(r.Body, 4097))
	d.DisallowUnknownFields()
	return r.ContentLength >= 0 && r.ContentLength <= 4096 && d.Decode(dst) == nil && d.Decode(new(any)) == io.EOF
}
func (s *rooms) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	project, actor := r.Header.Get("X-Forma-Project"), r.Header.Get("X-Forma-Actor")
	if subtle.ConstantTimeCompare([]byte("Bearer "+s.key), []byte(r.Header.Get("Authorization"))) != 1 || !identity.MatchString(project) || !identity.MatchString(actor) {
		failure(w, 403)
		return
	}
	now := s.now().In(shanghai)
	day := func(offset int) string { return now.AddDate(0, 0, offset).Format(time.DateOnly) }
	valid := func(slot int) bool { return slot == 10 || slot == 14 || slot == 16 }
	ctx := r.Context()
	switch r.Method + " " + r.URL.Path {
	case "GET /slots":
		offset, _ := strconv.Atoi(r.URL.Query().Get("day"))
		slot, _ := strconv.Atoi(r.URL.Query().Get("slot"))
		if offset < 1 || offset > 3 || !valid(slot) {
			failure(w, 400)
			return
		}
		result := reservation{Date: day(offset), Slot: slot}
		var owner string
		err := s.db.QueryRowContext(ctx, "SELECT actor,code,seats,topic FROM bookings WHERE project=? AND day=? AND slot=? AND canceled=0", project, result.Date, slot).Scan(&owner, &result.Code, &result.Seats, &result.Topic)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			result.Available = true
		case err != nil:
			failure(w, 500)
			return
		case owner == actor:
			result.Mine = true
		default:
			result.Code = ""
			result.Topic = ""
			result.Seats = 0
		}
		reply(w, 200, result)
	case "POST /book":
		var in struct {
			Date        string
			Slot, Seats int
			Topic       string
		}
		if !payload(r, &in) || !valid(in.Slot) || in.Seats < 2 || in.Seats > 6 || strings.TrimSpace(in.Topic) == "" || utf8.RuneCountInString(in.Topic) > 40 || strings.ContainsRune(in.Topic, 0) {
			failure(w, 400)
			return
		}
		if in.Date != day(1) && in.Date != day(2) && in.Date != day(3) {
			failure(w, 409)
			return
		}
		var id [12]byte
		rand.Read(id[:])
		code := base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(id[:])
		result, err := s.db.ExecContext(ctx, "INSERT INTO bookings(code,project,actor,day,slot,seats,topic) VALUES(?,?,?,?,?,?,?) ON CONFLICT(project,day,slot) WHERE canceled=0 DO NOTHING", code, project, actor, in.Date, in.Slot, in.Seats, strings.TrimSpace(in.Topic))
		if err != nil {
			failure(w, 500)
			return
		}
		if n, _ := result.RowsAffected(); n == 0 {
			failure(w, 409)
			return
		}
		reply(w, 201, map[string]any{"code": code})
	case "POST /cancel":
		var in struct{ Code string }
		if !payload(r, &in) || in.Code == "" {
			failure(w, 400)
			return
		}
		// Only the original holder can cancel. An old receipt cannot cancel
		// another booking, even if it occupies exactly the same slot.
		result, err := s.db.ExecContext(ctx, `UPDATE bookings SET canceled=1 WHERE code=? AND project=? AND actor=? AND canceled=0
    AND (day>? OR (day=? AND slot>?))`, in.Code, project, actor, day(0), day(0), now.Hour())
		if err != nil {
			failure(w, 500)
			return
		}
		if n, _ := result.RowsAffected(); n == 0 {
			failure(w, 409)
			return
		}
		reply(w, 200, map[string]any{"cancelled": true})
	default:
		failure(w, 404)
	}
}
func main() {
	path := os.Getenv("ROOMS_DB")
	if path == "" {
		path = "data/rooms.db"
	}
	app, err := openRooms(path, os.Getenv("FORMA_SECRET_ROOMS"))
	if err != nil {
		log.Fatal(err)
	}
	defer app.db.Close()
	server := http.Server{Addr: "127.0.0.1:7839", Handler: app, ReadTimeout: 5 * time.Second, WriteTimeout: 8 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	listener, err := net.Listen("tcp", server.Addr)
	if err != nil {
		log.Fatal(err)
	}
	fmt.Println("Rooms API listening on", server.Addr)
	if err := server.Serve(listener); err != nil {
		log.Print(err)
		os.Exit(1)
	}
}
