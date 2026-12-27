package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"forma/internal/mcpgrant"
	"net/http"
	"slices"
	"strings"
	"time"
)

func listMembers(q *request) (any, error) {
	type member struct {
		user
		Role string `json:"role"`
	}
	rows, err := q.tx.Query(`SELECT u.id,u.name,m.role FROM members m JOIN users u ON u.id=m.user_id
   WHERE m.project=? ORDER BY m.role='owner' DESC,m.rowid`, q.project)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(m *member) error { return rows.Scan(&m.ID, &m.Name, &m.Role) })
}

func setMember(q *request) (any, error) {
	var in struct{ Name, Role string }
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	labels := map[string]string{"viewer": "查看", "commenter": "评论", "editor": "编辑"}
	if labels[in.Role] == "" {
		return nil, bad("请选择查看、评论或编辑权限")
	}
	in.Name = strings.TrimSpace(in.Name)
	if !username.MatchString(in.Name) {
		return nil, bad("请输入完整用户名")
	}
	var target user
	err := q.tx.QueryRow("SELECT id,name FROM users WHERE name=?", in.Name).Scan(&target.ID, &target.Name)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, &problem{404, "找不到此用户，请确认对方已注册且用户名完整"}
	}
	if err != nil {
		return nil, err
	}
	if target.ID == q.user.ID {
		return nil, bad("无法更改项目所有者权限")
	}
	_, err = q.tx.Exec(`INSERT INTO members(project,user_id,role) VALUES(?,?,?)
  ON CONFLICT(project,user_id) DO UPDATE SET role=excluded.role`, q.project, target.ID, in.Role)
	if err != nil {
		return nil, err
	}
	return nil, q.event(fmt.Sprintf("授予 %s %s权限", target.Name, labels[in.Role]))
}

func removeMember(q *request) (any, error) {
	id := q.PathValue("member")
	if id == q.user.ID {
		return nil, bad("无法移除项目所有者")
	}
	var name string
	err := q.tx.QueryRow(`DELETE FROM members WHERE project=? AND user_id=? AND role<>'owner'
  RETURNING (SELECT name FROM users WHERE id=?)`, q.project, id, id).Scan(&name)
	if err != nil {
		return nil, err
	}
	return nil, q.event("移除成员 " + name)
}

func expiry(days int) (int64, error) {
	if days < 1 || days > 90 {
		return 0, bad("有效期应为 1–90 天")
	}
	return time.Now().Add(time.Duration(days) * 24 * time.Hour).Unix(), nil
}

func listTokens(q *request) (any, error) {
	type item struct {
		MultiProject bool   `json:"multiProject,omitempty"`
		ID           string `json:"id"`
		Name         string `json:"name"`
		Scope        string `json:"scope"`
		ExpiresAt    string `json:"expiresAt"`
	}
	rows, err := q.tx.Query(`SELECT id,label,scope,expires FROM tokens WHERE project=? AND user_id=? AND expires>? ORDER BY rowid DESC`, q.project, q.user.ID, time.Now().Unix())
	if err != nil {
		return nil, err
	}
	return collect(rows, func(t *item) error {
		var expires int64
		if err := rows.Scan(&t.ID, &t.Name, &t.Scope, &expires); err != nil {
			return err
		}
		t.MultiProject = mcpgrant.GroupedID(t.ID)
		t.ExpiresAt = time.Unix(expires, 0).UTC().Format(time.RFC3339)
		return nil
	})
}

func tokenProjects(q *request, selected []string, scope string, days int) ([]string, error) {
	if selected == nil {
		selected = []string{q.project}
	}
	ids, err := mcpgrant.Projects("", selected)
	if err != nil {
		return nil, bad(err.Error())
	}
	if !slices.Contains(ids, q.project) {
		return nil, bad("请保留当前项目")
	}
	for _, id := range ids {
		var role string
		err := q.tx.QueryRowContext(q.Context(), "SELECT role FROM members WHERE project=? AND user_id=?", id, q.user.ID).Scan(&role)
		if errors.Is(err, sql.ErrNoRows) {
			return nil, forbidden
		}
		if err != nil {
			return nil, err
		}
		if rank[role] < rank[scopeRole[scope]] {
			return nil, forbidden
		}
	}
	return ids, nil
}

func createToken(q *request) (any, error) {
	var in struct {
		Name, Scope string
		ProjectIDs  []string `json:"projectIds"`
		Days        int
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	in.Name = strings.TrimSpace(in.Name)
	if !validText(in.Name, 60) {
		return nil, bad("令牌名应为 1–60 字")
	}
	if scopeRole[in.Scope] == "" || rank[scopeRole[in.Scope]] > rank[q.role] {
		return nil, forbidden
	}
	expires, err := expiry(in.Days)
	if err != nil {
		return nil, err
	}
	projects, err := tokenProjects(q, in.ProjectIDs, in.Scope, in.Days)
	if err != nil {
		return nil, err
	}
	token, grants := mcpgrant.New(projects)
	now := timestamp()
	for _, g := range grants {
		if _, err = q.tx.Exec(`INSERT INTO tokens(id,digest,project,user_id,label,scope,expires,created) VALUES(?,?,?,?,?,?,?,?)`,
			g.ID, g.Digest, g.Project, q.user.ID, in.Name, in.Scope, expires, now); err != nil {
			return nil, err
		}
		if _, err = q.tx.Exec("INSERT INTO events(project,author,via,action,created) VALUES(?,?,'',?,?)", g.Project, q.user.ID, "创建 MCP 令牌（"+in.Scope+"）", now); err != nil {
			return nil, err
		}
	}
	return map[string]string{"token": token}, nil
}

func revokeToken(q *request) (any, error) {
	var scope string
	err := q.tx.QueryRow("DELETE FROM tokens WHERE project=? AND user_id=? AND id=? RETURNING scope",
		q.project, q.user.ID, q.PathValue("token")).Scan(&scope)
	if err != nil {
		return nil, err
	}
	return nil, q.event("撤销 MCP 令牌（" + scope + "）")
}

func listShares(q *request) (any, error) {
	type item struct {
		ID        string `json:"id"`
		Version   int    `json:"version"`
		ExpiresAt string `json:"expiresAt"`
	}
	rows, err := q.tx.Query("SELECT id,version,expires FROM shares WHERE project=? AND expires>? ORDER BY rowid DESC", q.project, time.Now().Unix())
	if err != nil {
		return nil, err
	}
	return collect(rows, func(t *item) error {
		var expires int64
		if err := rows.Scan(&t.ID, &t.Version, &expires); err != nil {
			return err
		}
		t.ExpiresAt = time.Unix(expires, 0).UTC().Format(time.RFC3339)
		return nil
	})
}

func createShare(q *request) (any, error) {
	var in struct{ BaseVersion, Days int }
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	status, err := q.checkVersion(in.BaseVersion)
	if err != nil {
		return nil, err
	}
	expires, err := expiry(in.Days)
	if err != nil {
		return nil, err
	}
	token := secret("fl_")
	_, err = q.tx.Exec("INSERT INTO shares(id,digest,project,version,status,expires,created) VALUES(?,?,?,?,?,?,?)",
		rand.Text(), digest(token), q.project, in.BaseVersion, status, expires, timestamp())
	if err != nil {
		return nil, err
	}
	return map[string]string{"token": token}, q.event(fmt.Sprintf("分享只读快照 v%d", in.BaseVersion))
}

func revokeShare(q *request) (any, error) {
	var v int
	if err := q.tx.QueryRow("DELETE FROM shares WHERE project=? AND id=? RETURNING version", q.project, q.PathValue("share")).Scan(&v); err != nil {
		return nil, err
	}
	return nil, q.event(fmt.Sprintf("撤销分享 v%d", v))
}

// Return only the pinned version, even if status subsequently changes. A
// share is a capability to read the content, never a member session.
func (s *store) shared(w http.ResponseWriter, r *http.Request) {
	var d projectDetail
	var design string
	d.Role = "viewer"
	token := r.PathValue("token")
	if r.Method == http.MethodHead {
		var active bool
		err := s.readers.QueryRowContext(r.Context(), "SELECT EXISTS(SELECT 1 FROM shares WHERE digest=? AND expires>?)", digest(token), time.Now().Unix()).Scan(&active)
		switch {
		case err != nil:
			w.WriteHeader(http.StatusInternalServerError)
		case !active:
			w.WriteHeader(http.StatusNotFound)
		default:
			w.WriteHeader(http.StatusOK)
		}
		return
	}
	if !strings.HasPrefix(token, "fl_") {
		respond(w, nil, missing)
		return
	}
	err := s.readers.QueryRowContext(r.Context(), `SELECT p.id,v.title,v.version,s.status,s.created,p.kind,v.document,v.design
    FROM shares s JOIN projects p ON p.id=s.project JOIN revisions v ON v.project=s.project AND v.version=s.version
    WHERE s.digest=? AND s.expires>?`, digest(token), time.Now().Unix()).
		Scan(&d.ID, &d.Title, &d.Version, &d.Status, &d.UpdatedAt, &d.Kind, &d.Document, &design)
	d.Design = json.RawMessage(design)
	respond(w, d, err)
}
