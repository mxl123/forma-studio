package main

import (
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"unicode/utf8"
)

type problem struct {
	code    int
	message string
}

func (p *problem) Error() string { return p.message }
func bad(message string) error   { return &problem{http.StatusBadRequest, message} }

var (
	noSession = &problem{401, "请登录或检查凭据是否有效"}
	forbidden = &problem{403, "当前权限不足"}
	missing   = &problem{404, "内容不存在或已无权访问"}
	conflict  = &problem{409, "版本已更新，请刷新后合并修改"}
	tooMany   = &problem{429, "操作太频繁，请稍后再试"}
)

type user struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type request struct {
	*http.Request
	tx                     *sql.Tx
	user                   user
	role, project, tokenID string
}
type endpoint func(*request) (any, error)

func (s *store) api() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("POST /api/register", s.authenticate)
	mux.HandleFunc("POST /api/login", s.authenticate)
	mux.HandleFunc("POST /api/logout", s.logout)
	mux.HandleFunc("POST /api/password", s.changePassword)
	mux.HandleFunc("GET /api/shared/{token}", s.shared)
	// Browser and MCP requests use the same ACL. A client token must also
	// pass an explicit route allowlist and is always restricted to its project.
	route := func(pattern, role string, allowMCP bool, fn endpoint) {
		mux.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			data, err := s.dispatch(r, role, allowMCP, fn)
			respond(w, data, err)
		})
	}
	s.imageRoutes(mux)
	route("GET /api/projects/{id}/connectors", "editor", true, s.connectorCatalog)
	mux.HandleFunc("POST /api/projects/{id}/connectors/{connector}", s.callConnector)
	route("POST /api/projects/{id}/assets", "editor", false, addImage)
	workflowRoutes(route)
	liveRoutes(route)
	route("GET /api/projects/{id}/canvas", "editor", false, readCanvas)
	route("POST /api/projects/{id}/canvas", "editor", false, writeCanvas)
	mux.HandleFunc("GET /api/projects/{id}/stream", s.stream)
	route("GET /api/me", "", false, func(q *request) (any, error) { return q.user, nil })
	route("GET /api/projects", "", false, listProjects)
	route("POST /api/projects", "", false, createProject)
	route("GET /api/projects/{id}", "viewer", true, getProject)
	route("GET /api/projects/{id}/cover", "viewer", false, projectCover)
	route("PUT /api/projects/{id}", "editor", true, saveProject)
	route("DELETE /api/projects/{id}", "owner", false, deleteProject)
	route("POST /api/projects/{id}/archive", "viewer", false, setArchived)
	route("POST /api/projects/{id}/status", "editor", false, setStatus)
	route("GET /api/projects/{id}/versions", "viewer", true, listVersions)
	route("GET /api/projects/{id}/versions/{number}", "viewer", true, getProject)
	route("GET /api/projects/{id}/threads", "viewer", true, listThreads)
	route("POST /api/projects/{id}/threads", "commenter", true, addThread)
	route("POST /api/projects/{id}/threads/{thread}/reply", "commenter", true, addReply)
	route("POST /api/projects/{id}/threads/{thread}/resolve", "editor", false, resolveThread)
	route("GET /api/projects/{id}/members", "viewer", false, listMembers)
	route("POST /api/projects/{id}/members", "owner", false, setMember)
	route("DELETE /api/projects/{id}/members/{member}", "owner", false, removeMember)
	route("GET /api/projects/{id}/shares", "owner", false, listShares)
	route("POST /api/projects/{id}/shares", "owner", false, createShare)
	route("DELETE /api/projects/{id}/shares/{share}", "owner", false, revokeShare)
	route("GET /api/projects/{id}/tokens", "viewer", false, listTokens)
	route("POST /api/projects/{id}/tokens", "viewer", false, createToken)
	route("DELETE /api/projects/{id}/tokens/{token}", "viewer", false, revokeToken)
	route("GET /api/projects/{id}/events", "viewer", false, listEvents)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { respond(w, nil, missing) })
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
		mux.ServeHTTP(w, r)
	})
}

func (s *store) dispatch(r *http.Request, role string, allowMCP bool, fn endpoint) (out any, err error) {
	pool := s.db
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		pool = s.readers
	}
	// Buffer request bodies before taking a write lock. An unauthenticated
	// slow upload must not hold the single SQLite writer.
	if r.Body != nil && r.Method != http.MethodGet && r.Method != http.MethodHead {
		if r.Header.Get("Authorization") == "" {
			if _, err := r.Cookie(s.cookieName()); err != nil {
				return nil, noSession
			}
		}
		raw, err := io.ReadAll(r.Body)
		if err != nil {
			return nil, err
		}
		r.Body = io.NopCloser(bytes.NewReader(raw))
	}
	tx, err := pool.BeginTx(r.Context(), nil)
	if err != nil {
		return nil, err
	}
	// database/sql can roll back on disconnect before Scan or Commit runs.
	// Keep ErrTxDone visible for transactions with a live request.
	defer func() {
		// Rows.Scan can also lose the race to automatic rollback between
		// Next and Scan. database/sql does not export errRowsClosed.
		if err != nil && r.Context().Err() == context.Canceled &&
			(errors.Is(err, sql.ErrTxDone) || err.Error() == "sql: Rows are closed") {
			err = context.Canceled
		}
	}()
	defer tx.Rollback()
	q := &request{Request: r, tx: tx, project: r.PathValue("id")}
	if err := s.authorize(q, role, allowMCP); err != nil {
		return nil, err
	}
	data, err := fn(q)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	if q.project != "" && pool == s.db {
		kind := "project"
		if strings.HasSuffix(r.URL.Path, "/canvas") {
			kind = "canvas"
		} else if strings.HasSuffix(r.URL.Path, "/live") {
			if reply, ok := data.(liveReply); ok && !reply.applied {
				return data, nil
			}
			kind = "live"
		}
		s.updates.wake(q.project, kind)
	}
	return data, nil
}

func respond(w http.ResponseWriter, data any, err error) {
	status := http.StatusOK
	if err != nil {
		var p *problem
		var tooLarge *http.MaxBytesError
		switch {
		case errors.As(err, &p):
		case errors.As(err, &tooLarge):
			p = &problem{413, "请求内容超过大小限制"}
		case errors.Is(err, sql.ErrNoRows):
			p = missing
		case errors.Is(err, context.Canceled):
			p = &problem{http.StatusRequestTimeout, "请求已取消，请先核对当前状态"}
		default:
			slog.Error("api request failed", "error", err)
			p = &problem{500, "服务暂时不可用，请稍后再试"}
		}
		status = p.code
		data = map[string]string{"error": p.message}
	}
	if data == nil {
		data = struct{}{}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(data); err != nil {
		slog.Debug("write response", "error", err)
	}
}

func decode(r *http.Request, target any) error {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	if err := d.Decode(target); err != nil {
		var limit *http.MaxBytesError
		if errors.As(err, &limit) {
			return limit
		}
		return bad("请检查提交内容的 JSON 格式和字段")
	}
	if d.Decode(new(any)) != io.EOF {
		return bad("只允许提交单个 JSON 对象")
	}
	return nil
}

func validText(s string, limit int) bool {
	return strings.TrimSpace(s) != "" && utf8.RuneCountInString(s) <= limit && !strings.ContainsRune(s, 0)
}

func collect[T any](rows *sql.Rows, scan func(*T) error) ([]T, error) {
	defer rows.Close()
	out := []T{}
	for rows.Next() {
		var el T
		if err := scan(&el); err != nil {
			return nil, err
		}
		out = append(out, el)
	}
	return out, rows.Err()
}

func (q *request) event(action string) error {
	_, err := q.tx.Exec("INSERT INTO events(project,author,via,action,created) VALUES(?,?,?,?,?)", q.project, q.user.ID, q.tokenID, action, timestamp())
	return err
}
