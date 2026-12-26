package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"unicode/utf16"
)

// A project has one working document. The OT cursor advances independently of
// immutable delivery versions so a checkpoint does not interrupt other editors.
func ensureLiveSchema(tx *sql.Tx) error {
	_, err := tx.Exec(`
 CREATE TABLE IF NOT EXISTS live_documents (
   project TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
   seq INTEGER NOT NULL,
   bytepos INTEGER NOT NULL,
   document TEXT NOT NULL,
   author TEXT NOT NULL REFERENCES users(id),
   updated TEXT NOT NULL
 ) STRICT;
 CREATE TABLE IF NOT EXISTS live_edits (
   project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
   seq INTEGER NOT NULL,
   bytepos INTEGER NOT NULL,
   client TEXT NOT NULL,
   ops TEXT NOT NULL CHECK(json_valid(ops)),
   PRIMARY KEY(project,seq)
 ) STRICT;
 CREATE INDEX IF NOT EXISTS live_by_bytes ON live_edits(project,bytepos);`)
	return err
}

func liveRoutes(route func(string, string, bool, endpoint)) {
	room := newPresence()
	route("GET /api/projects/{id}/live", "editor", false, room.sync)
	route("POST /api/projects/{id}/live", "editor", false, room.sync)
}

const (
	maxLiveDoc     = 512 << 10
	maxLiveBatch   = 32
	maxLiveOps     = 4096
	maxLiveHistory = 12 << 20
)

type livePeer struct {
	Client   string `json:"client"`
	Name     string `json:"name"`
	Revision int    `json:"revision"`
	Anchor   int    `json:"anchor"`
	Head     int    `json:"head"`
}
type liveEdit struct {
	ClientID string          `json:"clientID"`
	Changes  json.RawMessage `json:"changes"`
}
type liveReply struct {
	applied  bool       // for SSE wake-ups only; a stale retry never mutates the log
	Revision int        `json:"revision"`
	Document *string    `json:"document,omitempty"`
	Updates  []liveEdit `json:"updates"`
	Peers    []livePeer `json:"peers"`
}
type liveHead struct {
	revision int
	bytepos  int64
}
type liveRequest struct {
	Client  string            `json:"client"`
	Since   int               `json:"since"`
	Updates []json.RawMessage `json:"updates"`
	Active  bool              `json:"active"`
	Anchor  int               `json:"anchor"`
	Head    int               `json:"head"`
}

func (q *request) loadLiveHead() (liveHead, error) {
	var h liveHead
	err := q.tx.QueryRow("SELECT seq,bytepos FROM live_documents WHERE project=?", q.project).Scan(&h.revision, &h.bytepos)
	if errors.Is(err, sql.ErrNoRows) {
		return h, nil
	}
	return h, err
}

func normalizeLive(input string) string {
	return strings.ReplaceAll(strings.ReplaceAll(input, "\r\n", "\n"), "\r", "\n")
}

func (q *request) liveBody() (string, error) {
	var body string
	err := q.tx.QueryRow(`SELECT COALESCE(d.document,v.document) FROM projects p
   JOIN revisions v ON v.project=p.id AND v.version=p.version
   LEFT JOIN live_documents d ON d.project=p.id WHERE p.id=?`, q.project).Scan(&body)
	return normalizeLive(body), err
}

func (q *request) livePending(base int) (bool, error) {
	var working, published string
	err := q.tx.QueryRow(`SELECT d.document,v.document FROM live_documents d
   JOIN revisions v ON v.project=d.project AND v.version=? WHERE d.project=?`, base, q.project).Scan(&working, &published)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	return working != normalizeLive(published), err
}

// Call under the normal project save transaction, before advancing the
// project version. AI tokens cannot see or accidentally publish a private draft.
func (q *request) commitLive(base int, document string, expected *int) error {
	h, err := q.loadLiveHead()
	if err != nil {
		return err
	}
	if expected != nil && *expected != h.revision {
		return staleLive
	}
	pending, err := q.livePending(base)
	if err != nil {
		return err
	}
	if pending && (q.tokenID != "" || expected == nil) {
		return staleLive
	}
	current, err := q.liveBody()
	if err != nil {
		return err
	}
	document = normalizeLive(document)
	if document == current {
		return nil
	}
	if pending {
		return staleLive
	}
	// A human import or a regular MCP commit with no outstanding shared text
	// is another ordered edit. Peers can rebase their in-flight typing over it.
	diff, err := liveReplacement(current, document)
	if err != nil {
		return err
	}
	return q.recordLive(&h, "version:"+strconv.Itoa(base+1), []json.RawMessage{diff}, document)
}

var staleLive = &problem{409, "协作文档已更新，请同步并确认工作草稿后再保存版本"}

func liveReplacement(before, after string) (json.RawMessage, error) {
	a, b := []rune(before), []rune(after)
	start, end := 0, 0
	for start < len(a) && start < len(b) && a[start] == b[start] {
		start++
	}
	for end < len(a)-start && end < len(b)-start && a[len(a)-end-1] == b[len(b)-end-1] {
		end++
	}
	units := func(s []rune) int {
		n := 0
		for _, r := range s {
			n += utf16.RuneLen(r)
		}
		return n
	}
	change := []any{units(a[start : len(a)-end])}
	if start+end < len(b) {
		for _, line := range strings.Split(string(b[start:len(b)-end]), "\n") {
			change = append(change, line)
		}
	}
	out := []any{}
	if start > 0 {
		out = append(out, units(a[:start]))
	}
	out = append(out, change)
	if end > 0 {
		out = append(out, units(a[len(a)-end:]))
	}
	return json.Marshal(out)
}

func (room *livePresence) sync(q *request) (any, error) {
	in := liveRequest{Since: -1, Anchor: -1, Head: -1}
	if q.Method == http.MethodPost {
		if err := decode(q.Request, &in); err != nil {
			return nil, err
		}
		if len(in.Updates) < 1 || len(in.Updates) > maxLiveBatch || in.Since < 0 {
			return nil, bad("协作提交批次无效")
		}
	} else {
		args := q.URL.Query()
		in.Client = args.Get("client")
		in.Active = args.Get("active") == "1"
		if raw := args.Get("since"); raw != "" {
			n, err := strconv.Atoi(raw)
			if err != nil || n < -1 {
				return nil, bad("无效的协作序号")
			}
			in.Since = n
		}
		for key, ptr := range map[string]*int{"anchor": &in.Anchor, "head": &in.Head} {
			if raw := args.Get(key); raw != "" {
				n, err := strconv.Atoi(raw)
				if err != nil {
					return nil, bad("无效的光标位置")
				}
				*ptr = n
			}
		}
	}
	if !idPattern.MatchString(in.Client) || len(in.Client) < 8 || in.Anchor < -1 || in.Head < -1 || in.Head > maxLiveDoc || in.Anchor > maxLiveDoc {
		return nil, bad("协作客户端或光标位置无效")
	}
	h, err := q.loadLiveHead()
	if err != nil {
		return nil, err
	}
	client := q.user.ID + ":" + in.Client
	peerRev := in.Since
	// The log precedes local changes in the reply. Older clients always
	// receive missing updates and transform locally before retrying.
	reply, err := q.liveDelta(h, in.Since)
	if err != nil {
		return nil, err
	}
	if q.Method == http.MethodPost && (in.Since == h.revision ||
		(q.URL.Query().Get("rebase") == "disjoint" && rebaseLiveBatch(&in, client, reply))) {
		document, err := q.liveBody()
		if err != nil {
			return nil, err
		}
		// Never trust a client-provided resulting string. Reconstruct each
		// CodeMirror ChangeSet against the exact acknowledged server text.
		for i, raw := range in.Updates {
			document, err = applyLive(document, raw)
			if err != nil {
				return nil, err
			}
			// Compact untrusted JSON before storage and enforce a per-batch bound.
			var buf bytes.Buffer
			if err = json.Compact(&buf, raw); err != nil {
				return nil, bad("变更数据格式错误")
			}
			in.Updates[i] = buf.Bytes()
		}
		if err = q.recordLive(&h, client, in.Updates, document); err != nil {
			return nil, err
		}
		peerRev = h.revision
		reply.applied = true
		reply.Revision = h.revision
		// The transaction has the exact ordered edits already. Rebased
		// replies are bounded to 96 operations and a small combined payload.
		total := 0
		for _, raw := range in.Updates {
			reply.Updates = append(reply.Updates, liveEdit{ClientID: client, Changes: raw})
			total += len(raw)
			if total > 1<<20 {
				break
			}
		}
	}
	reply.Peers = room.update(q.project, livePeer{Client: client, Name: q.user.Name, Revision: peerRev, Anchor: in.Anchor, Head: in.Head}, in.Active)
	return reply, nil
}

func (q *request) recordLive(h *liveHead, client string, updates []json.RawMessage, document string) error {
	for _, raw := range updates {
		h.revision++
		h.bytepos += int64(len(raw))
		if _, err := q.tx.Exec("INSERT INTO live_edits(project,seq,bytepos,client,ops) VALUES(?,?,?,?,?)", q.project, h.revision, h.bytepos, client, string(raw)); err != nil {
			return err
		}
	}
	_, err := q.tx.Exec(`INSERT INTO live_documents(project,seq,bytepos,document,author,updated) VALUES(?,?,?,?,?,?)
  ON CONFLICT(project) DO UPDATE SET seq=excluded.seq, bytepos=excluded.bytepos,
   document=excluded.document,author=excluded.author,updated=excluded.updated`,
		q.project, h.revision, h.bytepos, document, q.user.ID, timestamp())
	if err != nil {
		return err
	}
	if h.revision > maxLiveOps {
		if _, err = q.tx.Exec("DELETE FROM live_edits WHERE project=? AND seq<=?", q.project, h.revision-maxLiveOps); err != nil {
			return err
		}
	}
	if h.bytepos > maxLiveHistory {
		_, err = q.tx.Exec("DELETE FROM live_edits WHERE project=? AND bytepos<=?", q.project, h.bytepos-maxLiveHistory)
	}
	return err
}

func (q *request) liveDelta(h liveHead, since int) (liveReply, error) {
	result := liveReply{Revision: h.revision, Updates: []liveEdit{}}
	if since == h.revision {
		return result, nil
	}
	if since >= 0 && since < h.revision {
		rows, err := q.tx.Query(`SELECT seq,client,ops FROM live_edits WHERE project=? AND seq>? ORDER BY seq LIMIT 128`, q.project, since)
		if err != nil {
			return result, err
		}
		defer rows.Close()
		total := 0
		for rows.Next() {
			var seq int
			var client, ops string
			if err = rows.Scan(&seq, &client, &ops); err != nil {
				return result, err
			}
			if seq != since+len(result.Updates)+1 {
				break
			}
			result.Updates = append(result.Updates, liveEdit{ClientID: client, Changes: json.RawMessage(ops)})
			total += len(ops)
			if total > 1<<20 {
				break
			}
		}
		if err = rows.Err(); err != nil {
			return result, err
		}
		if len(result.Updates) > 0 {
			return result, nil
		}
		if err := rows.Close(); err != nil {
			return result, err
		}
	}
	doc, err := q.liveBody()
	result.Document = &doc
	return result, err
}
