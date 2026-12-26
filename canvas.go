package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strconv"
	"sync"
	"time"
)

// Canvas edits are working state. A normal revision is the only way to
// publish them to reviewers, links and MCP.
const canvasSchema = `
 CREATE TABLE IF NOT EXISTS canvas_drafts(
 project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
 version INTEGER NOT NULL,
 seq INTEGER NOT NULL,
 design TEXT NOT NULL CHECK(json_valid(design)),
 dirty INTEGER NOT NULL,
 author TEXT NOT NULL REFERENCES users(id),
 updated TEXT NOT NULL
 ) STRICT;`

var staleCanvas = &problem{409, "共享画布有新改动，请先核对同步后的设计再保存版本"}

// Both arguments have already passed validateDesign. Most saves submit the
// exact synchronized JSON, in which case no decoding is necessary. Otherwise,
// only decode changed pages and top-level collections into comparison trees.
// Object order and whitespace are insignificant. Array order is significant.
func sameCanvas(a, b []byte) bool {
	if len(a) != 0 && bytes.Equal(a, b) {
		return true
	}
	var left, right map[string]json.RawMessage
	if json.Unmarshal(a, &left) != nil || json.Unmarshal(b, &right) != nil || len(left) != len(right) {
		return false
	}
	for key, raw := range left {
		other, ok := right[key]
		if !ok {
			return false
		}
		if key != "pages" {
			if !sameCanvasSection(raw, other) {
				return false
			}
			continue
		}
		if bytes.Equal(raw, other) {
			continue
		}
		var x, y []json.RawMessage
		if json.Unmarshal(raw, &x) != nil || json.Unmarshal(other, &y) != nil || len(x) != len(y) {
			return false
		}
		for i := range x {
			if !sameCanvasSection(x[i], y[i]) {
				return false
			}
		}
	}
	return true
}

func sameCanvasSection(a, b []byte) bool {
	if bytes.Equal(a, b) {
		return true
	}
	var x, y any
	return json.Unmarshal(a, &x) == nil && json.Unmarshal(b, &y) == nil && reflect.DeepEqual(x, y)
}

func (q *request) canvasPending() (bool, error) {
	var pending bool
	err := q.tx.QueryRow("SELECT EXISTS(SELECT 1 FROM canvas_drafts WHERE project=? AND dirty=1)", q.project).Scan(&pending)
	return pending, err
}

// The version and sequence are compared under the same writer lock as the
// revision insert. Clients can only reuse data already validated for this
// project. Inline writes retain the original semantic equality check.
func (q *request) commitCanvas(base int, c *change, expected *int, reuse bool) error {
	if reuse && q.tokenID != "" {
		return forbidden
	}

	var seq, version int
	var draft string
	var dirty bool
	err := q.tx.QueryRow("SELECT seq,version,design,dirty FROM canvas_drafts WHERE project=?", q.project).Scan(&seq, &version, &draft, &dirty)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if (expected != nil && *expected != seq) || (seq > 0 && version != base) {
		return staleCanvas
	}
	if reuse {
		if expected == nil || c.Design != nil {
			return staleCanvas
		}
		if seq == 0 {
			if err = q.tx.QueryRow("SELECT design FROM revisions WHERE project=? AND version=?", q.project, base).Scan(&draft); err != nil {
				return err
			}
		}
		if len(draft) == 0 || len(draft) > 6<<20 {
			return staleCanvas
		}
		c.Design = json.RawMessage(draft)
		c.reusedCanvas = true
	} else if dirty && (q.tokenID != "" || expected == nil || !sameCanvas(c.Design, []byte(draft))) {
		return staleCanvas
	}
	if seq > 0 {
		_, err = q.tx.Exec("DELETE FROM canvas_drafts WHERE project=?", q.project)
		return err
	}
	return nil
}

func readCanvas(q *request) (any, error) {
	var version, seq int
	var name string
	var dirty bool
	err := q.tx.QueryRow(`SELECT p.version,coalesce(c.seq,0),coalesce(u.name,''),coalesce(c.dirty,0) FROM projects p
 LEFT JOIN canvas_drafts c ON c.project=p.id LEFT JOIN users u ON u.id=c.author WHERE p.id=?`, q.project).Scan(&version, &seq, &name, &dirty)
	if err != nil {
		return nil, err
	}
	result := map[string]any{"version": version, "revision": seq, "author": name, "dirty": dirty}
	if seq > 0 && q.URL.Query().Get("since") != strconv.Itoa(seq) {
		var raw string
		if err := q.tx.QueryRow("SELECT design FROM canvas_drafts WHERE project=?", q.project).Scan(&raw); err != nil {
			return nil, err
		}
		result["design"] = json.RawMessage(raw)
	}
	return result, nil
}

func writeCanvas(q *request) (any, error) {
	var in canvasWrite
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if _, err := q.checkVersion(in.BaseVersion); err != nil {
		return nil, err
	}
	if in.Revision == nil || *in.Revision < 0 {
		return nil, bad("缺少画布序号")
	}
	var seq int
	err := q.tx.QueryRow("SELECT seq FROM canvas_drafts WHERE project=?", q.project).Scan(&seq)
	if err != nil && !errors.Is(err, sql.ErrNoRows) {
		return nil, err
	}
	if seq != *in.Revision {
		return nil, staleCanvas
	}
	patch, err := in.patch()
	if err != nil {
		return nil, err
	}
	var dirty bool
	if patch != nil {
		source, err := q.canvasPatchSource(in.BaseVersion, seq)
		if err != nil {
			return nil, err
		}
		in.Design, dirty, err = patch.apply(source)
		if err != nil {
			return nil, err
		}
	}
	if err := validateDesignAt(in.Design, in.BaseVersion); err != nil {
		return nil, bad(err.Error())
	}
	if err := q.validateCanvasImages(in.Design); err != nil {
		return nil, err
	}
	if patch == nil || seq > 0 {
		var raw string
		if err = q.tx.QueryRow("SELECT design FROM revisions WHERE project=? AND version=?", q.project, in.BaseVersion).Scan(&raw); err != nil {
			return nil, err
		}
		dirty = !sameCanvas(in.Design, []byte(raw))
	}
	_, err = q.tx.Exec(`INSERT INTO canvas_drafts(project,version,seq,design,dirty,author,updated) VALUES(?,?,?,?,?,?,?)
 ON CONFLICT(project) DO UPDATE SET seq=excluded.seq,design=excluded.design,dirty=excluded.dirty,author=excluded.author,updated=excluded.updated`,
		q.project, in.BaseVersion, seq+1, string(in.Design), dirty, q.user.ID, timestamp())
	return map[string]any{"revision": seq + 1, "dirty": dirty}, err
}

// Send invalidations, never project content. Subscribe before initial sync;
// transactions are closed before waiting. Only mixed events promote to 'all'.
type changeHub struct {
	shuttingDown <-chan struct{}
	mu           sync.Mutex
	rooms        map[string]map[chan string]bool
}

func (h *changeHub) subscribe(project string) (chan string, func()) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms == nil {
		h.rooms = map[string]map[chan string]bool{}
	}
	if h.rooms[project] == nil {
		h.rooms[project] = map[chan string]bool{}
	}
	ch := make(chan string, 1)
	h.rooms[project][ch] = true
	return ch, func() {
		h.mu.Lock()
		defer h.mu.Unlock()
		delete(h.rooms[project], ch)
		if len(h.rooms[project]) == 0 {
			delete(h.rooms, project)
		}
	}
}
func (h *changeHub) wake(project, kind string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for ch := range h.rooms[project] {
		select {
		case ch <- kind:
		default:
			event := kind
			select {
			case previous := <-ch:
				if previous != kind {
					if (previous == "live" || previous == "canvas" || previous == "draft") && (kind == "live" || kind == "canvas") {
						event = "draft"
					} else {
						event = "all"
					}
				}
			default:
			}
			ch <- event
		}
	}
}

func (s *store) stream(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" || r.Header.Get("Authorization") != "" {
		respond(w, nil, forbidden)
		return
	}
	check := func() (string, error) {
		data, err := s.dispatch(r, "viewer", false, func(q *request) (any, error) { return q.role, nil })
		role, _ := data.(string)
		return role, err
	}
	events, end := s.updates.subscribe(r.PathValue("id"))
	defer end()
	if _, err := check(); err != nil {
		respond(w, nil, err)
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	w.Header().Set("Cache-Control", "no-store, no-transform")
	flush := http.NewResponseController(w)
	fmt.Fprint(w, "retry: 800\ndata: all\n\n")
	if flush.Flush() != nil {
		return
	}
	renew := time.NewTimer(42 * time.Second)
	defer renew.Stop()
	heartbeat := time.NewTicker(12 * time.Second)
	defer heartbeat.Stop()
	for {
		var kind string
		select {
		case <-s.updates.shuttingDown:
			return
		case <-r.Context().Done():
			return
		case <-renew.C:
			return
		case <-heartbeat.C:
		case kind = <-events:
		}
		role, err := check()
		if err != nil {
			fmt.Fprint(w, "data: revoked\n\n")
			flush.Flush()
			return
		}
		if rank[role] < rank["editor"] {
			if kind == "canvas" || kind == "live" || kind == "draft" {
				continue
			}
			if kind == "all" {
				kind = "project"
			}
		}
		if kind == "" {
			fmt.Fprint(w, ": ping\n\n")
		} else {
			fmt.Fprintf(w, "data: %s\n\n", kind)
		}
		if flush.Flush() != nil {
			return
		}
	}
}
