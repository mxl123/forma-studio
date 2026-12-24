package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"
)

type threadAnchor struct {
	Type   string   `json:"type"`
	PageID string   `json:"pageId,omitempty"`
	X      *float64 `json:"x,omitempty"`
	Y      *float64 `json:"y,omitempty"`
	Quote  string   `json:"quote,omitempty"`
}

type discussion struct {
	ID        string       `json:"id"`
	Version   int          `json:"version"`
	Anchor    threadAnchor `json:"anchor"`
	Resolved  bool         `json:"resolved"`
	Messages  []post       `json:"messages"`
	CreatedAt string       `json:"createdAt"`
}
type post struct {
	Author    string `json:"author"`
	Body      string `json:"body"`
	CreatedAt string `json:"createdAt"`
	AI        bool   `json:"ai"`
}

func listThreads(q *request) (any, error) {
	rows, err := q.tx.Query(`SELECT t.id,t.version,t.anchor,t.resolved,t.created,
  u.name,p.body,p.created,p.via<>'' FROM threads t JOIN posts p ON p.thread=t.id
  JOIN users u ON u.id=p.author WHERE t.project=? ORDER BY t.rowid,p.rowid`, q.project)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []discussion{}
	for rows.Next() {
		var d discussion
		var m post
		var anchor string
		if err := rows.Scan(&d.ID, &d.Version, &anchor, &d.Resolved, &d.CreatedAt, &m.Author, &m.Body, &m.CreatedAt, &m.AI); err != nil {
			return nil, err
		}
		if len(out) == 0 || out[len(out)-1].ID != d.ID {
			if err := json.Unmarshal([]byte(anchor), &d.Anchor); err != nil {
				return nil, err
			}
			out = append(out, d)
		}
		last := &out[len(out)-1]
		last.Messages = append(last.Messages, m)
	}
	return out, rows.Err()
}

func (q *request) validateAnchor(a threadAnchor, base int) error {
	if utf8.RuneCountInString(a.Quote) > 1000 || strings.ContainsRune(a.Quote, 0) {
		return bad("引用不得超过 1000 字")
	}
	switch a.Type {
	case "project", "document":
		if a.X != nil || a.Y != nil || a.PageID != "" {
			return bad("仅页面批注允许设置坐标")
		}
	case "page":
		if a.X == nil || a.Y == nil || *a.X < 0 || *a.Y < 0 || *a.X > 1 || *a.Y > 1 || !validText(a.PageID, 64) {
			return bad("页面批注需提供页面 ID 和 0–1 之间的相对坐标")
		}
		var found int
		err := q.tx.QueryRow(`SELECT 1 FROM revisions v,json_each(v.design,'$.pages') page
      WHERE v.project=? AND v.version=? AND json_extract(page.value,'$.id')=? LIMIT 1`, q.project, base, a.PageID).Scan(&found)
		if errors.Is(err, sql.ErrNoRows) {
			return bad("页面已不存在，请重新选择批注位置")
		}
		if err != nil {
			return err
		}
	default:
		return bad("请选择批注位置")
	}
	return nil
}

func addThread(q *request) (any, error) {
	var in struct {
		BaseVersion int
		Anchor      threadAnchor
		Body        string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if _, err := q.checkVersion(in.BaseVersion); err != nil {
		return nil, err
	}
	if err := q.validateAnchor(in.Anchor, in.BaseVersion); err != nil {
		return nil, err
	}
	anchor, err := json.Marshal(in.Anchor)
	if err != nil {
		return nil, err
	}
	id := rand.Text()
	_, err = q.tx.Exec("INSERT INTO threads(id,project,version,anchor,created) VALUES(?,?,?,?,?)", id, q.project, in.BaseVersion, string(anchor), timestamp())
	if err != nil {
		return nil, err
	}
	return q.addPost(id, in.Body, fmt.Sprintf("发起讨论 v%d", in.BaseVersion))
}

func addReply(q *request) (any, error) {
	var in struct{ Body string }
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	id := q.PathValue("thread")
	var resolved bool
	if err := q.tx.QueryRow("SELECT resolved FROM threads WHERE project=? AND id=?", q.project, id).Scan(&resolved); err != nil {
		return nil, err
	}
	if resolved {
		return nil, &problem{409, "此讨论已解决，请重新打开后回复"}
	}
	return q.addPost(id, in.Body, "回复讨论")
}

type commentReceipt struct {
	Posted   bool   `json:"posted"`
	ThreadID string `json:"threadId"`
}

func (q *request) addPost(id, body, action string) (any, error) {
	if !validText(body, 8000) {
		return nil, bad("讨论内容需要 1–8000 个字符")
	}
	_, err := q.tx.Exec("INSERT INTO posts(id,thread,author,via,body,created) VALUES(?,?,?,?,?,?)", rand.Text(), id, q.user.ID, q.tokenID, body, timestamp())
	if err != nil {
		return nil, err
	}
	if err := q.event(action); err != nil {
		return nil, err
	}
	// The browser expects an empty response. Return the transaction's own
	// thread ID to MCP clients so they never have to guess from a listing.
	if q.tokenID == "" {
		return nil, nil
	}
	return commentReceipt{Posted: true, ThreadID: id}, nil
}

func resolveThread(q *request) (any, error) {
	var in struct{ Resolved *bool }
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if in.Resolved == nil {
		return nil, bad("请选择处理状态")
	}
	result, err := q.tx.Exec("UPDATE threads SET resolved=? WHERE project=? AND id=?", *in.Resolved, q.project, q.PathValue("thread"))
	if err != nil {
		return nil, err
	}
	if n, err := result.RowsAffected(); err != nil {
		return nil, err
	} else if n == 0 {
		return nil, missing
	}
	action := "重新打开讨论"
	if *in.Resolved {
		action = "解决讨论"
	}
	return nil, q.event(action)
}

func listEvents(q *request) (any, error) {
	type auditEvent struct {
		Author    string `json:"author"`
		Action    string `json:"action"`
		CreatedAt string `json:"createdAt"`
		AI        bool   `json:"ai"`
	}
	rows, err := q.tx.Query(`SELECT u.name,e.action,e.created,e.via<>'' FROM events e JOIN users u ON u.id=e.author
  WHERE e.project=? ORDER BY e.id DESC LIMIT 100`, q.project)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(e *auditEvent) error { return rows.Scan(&e.Author, &e.Action, &e.CreatedAt, &e.AI) })
}
