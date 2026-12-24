package main

import (
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

// The task table is a projection of the current assignment for each version.
// The separate journal retains decisions, including those superseded by a
// return to draft, assignment change or removal. An assignment deliberately
// has no cascading membership FK: removal must never silently lift the gate.
const workflowSchema = `
CREATE TABLE IF NOT EXISTS review_tasks (
 id TEXT PRIMARY KEY,
 project TEXT NOT NULL,
 version INTEGER NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('design','dev','qa')),
 user_id TEXT NOT NULL REFERENCES users(id),
 state TEXT NOT NULL CHECK(state IN ('pending','accepted','changes','stale')),
 reason TEXT NOT NULL DEFAULT '',
 updated TEXT NOT NULL,
 UNIQUE(project,version,role,user_id),
 FOREIGN KEY(project,version) REFERENCES revisions(project,version) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS assigned_reviews ON review_tasks(user_id,state,project,version);

CREATE TABLE IF NOT EXISTS review_history (
 id INTEGER PRIMARY KEY,
 project TEXT NOT NULL,
 version INTEGER NOT NULL,
 round INTEGER NOT NULL CHECK(round>0),
 actor TEXT REFERENCES users(id),
 via TEXT NOT NULL,
 action TEXT NOT NULL,
 reason TEXT NOT NULL,
 created TEXT NOT NULL,
 FOREIGN KEY(project,version) REFERENCES revisions(project,version) ON DELETE CASCADE
) STRICT;
CREATE INDEX IF NOT EXISTS review_journal ON review_history(project,id);
CREATE INDEX IF NOT EXISTS review_round ON review_history(project,version,round);

-- Re-inviting a member must not revive either a vote or the ability to
-- respond to a withdrawn task. Already delivered versions remain immutable.
CREATE TRIGGER IF NOT EXISTS mark_removed_reviewer AFTER DELETE ON members
BEGIN
 INSERT INTO review_history(project,version,round,actor,via,action,reason,created)
 SELECT t.project,t.version,
        COALESCE((SELECT MAX(h.round) FROM review_history h WHERE h.project=t.project AND h.version=t.version),1),
        NULL,'',u.name || ' 已离开项目，' ||
        CASE t.role WHEN 'design' THEN '设计' WHEN 'dev' THEN '研发' ELSE '测试' END || '评审待改派',
        '',strftime('%Y-%m-%dT%H:%M:%fZ','now')
 FROM review_tasks t JOIN users u ON u.id=t.user_id
 JOIN projects p ON p.id=t.project AND p.version=t.version
 WHERE t.project=OLD.project AND t.user_id=OLD.user_id AND t.state<>'stale' AND p.status<>'approved';
 UPDATE review_tasks SET state='stale',reason='',updated=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 WHERE project=OLD.project AND user_id=OLD.user_id AND state<>'stale'
 AND version=(SELECT version FROM projects WHERE id=OLD.project AND status<>'approved');
END;
`

func workflowRoutes(route func(string, string, bool, endpoint)) {
	// A review assignment gives a named project member one narrow decision
	// capability. It never grants editing rights or delegates a signature to MCP.
	route("GET /api/reviews/inbox", "", false, reviewInbox)
	route("GET /api/projects/{id}/reviews", "viewer", false, listReviews)
	route("POST /api/projects/{id}/reviews", "owner", false, assignReview)
	route("POST /api/projects/{id}/reviews/{review}/manage", "owner", false, manageReview)
	route("POST /api/projects/{id}/reviews/{review}/decision", "viewer", false, decideReview)
}

var reviewRoles = map[string]string{"design": "设计", "dev": "研发", "qa": "测试"}
var reviewChanged = &problem{409, "评审任务已变化，请刷新后重试"}

type reviewTask struct {
	ID        string `json:"id"`
	Role      string `json:"role"`
	UserID    string `json:"userId"`
	Name      string `json:"name"`
	State     string `json:"state"`
	Reason    string `json:"reason"`
	UpdatedAt string `json:"updatedAt"`
	Mine      bool   `json:"mine"`
}
type reviewRecord struct {
	ID        string `json:"id"`
	Version   int    `json:"version"`
	Round     int    `json:"round"`
	Actor     string `json:"actor"`
	AI        bool   `json:"ai"`
	Action    string `json:"action"`
	Reason    string `json:"reason"`
	CreatedAt string `json:"createdAt"`
}
type reviewBoard struct {
	Version int            `json:"version"`
	Status  string         `json:"status"`
	Round   int            `json:"round"`
	Tasks   []reviewTask   `json:"tasks"`
	History []reviewRecord `json:"history"`
	More    bool           `json:"more"`
}

func (q *request) reviewRound(version int) (int, error) {
	var round int
	err := q.tx.QueryRow("SELECT COALESCE(MAX(round),1) FROM review_history WHERE project=? AND version=?", q.project, version).Scan(&round)
	return round, err
}

func (q *request) journalReview(version, nextRound int, action, reason string) error {
	round, err := q.reviewRound(version)
	if err != nil {
		return err
	}
	_, err = q.tx.Exec(`INSERT INTO review_history(project,version,round,actor,via,action,reason,created)
 VALUES(?,?,?,?,?,?,?,?)`, q.project, version, round+nextRound, q.user.ID, q.tokenID, action, reason, timestamp())
	return err
}

func (q *request) reviewEvent(version int, action, reason string) error {
	if err := q.journalReview(version, 0, action, reason); err != nil {
		return err
	}
	return q.event(fmt.Sprintf("%s v%d", action, version))
}

// Called inside insertRevision. Neither ordinary saves nor restores nor MCP
// writes can accidentally clear the previous revision's required reviewers.
func (q *request) inheritReviews(version int) error {
	if version <= 1 {
		return nil
	}
	result, err := q.tx.Exec(`INSERT INTO review_tasks(id,project,version,role,user_id,state,updated)
 SELECT lower(hex(randomblob(16))),t.project,?,t.role,t.user_id,
   CASE WHEN t.state='stale' OR m.user_id IS NULL THEN 'stale' ELSE 'pending' END,?
 FROM review_tasks t LEFT JOIN members m ON m.project=t.project AND m.user_id=t.user_id
 WHERE t.project=? AND t.version=? ORDER BY t.rowid`, version, timestamp(), q.project, version-1)
	if err != nil {
		return err
	}
	count, err := result.RowsAffected()
	if err != nil || count == 0 {
		return err
	}
	return q.journalReview(version, 0, fmt.Sprintf("沿用 v%d 的 %d 项评审安排，需重新评审", version-1, count), "")
}

// The status change, discussion check and vote check share one SQLite
// writer transaction. A previous-round browser cannot vote after a reset.
func (q *request) reviewTransition(version int, status string) error {
	switch status {
	case "approved":
		var blocked bool
		err := q.tx.QueryRow(`SELECT EXISTS(
    SELECT 1 FROM review_tasks t LEFT JOIN members m ON m.project=t.project AND m.user_id=t.user_id
    WHERE t.project=? AND t.version=? AND (t.state<>'accepted' OR m.user_id IS NULL))`, q.project, version).Scan(&blocked)
		if err != nil {
			return err
		}
		if blocked {
			return &problem{409, "请先完成所有指定评审，离开的成员需改派或移除"}
		}
		return q.journalReview(version, 0, "确认交付", "")
	case "draft":
		_, err := q.tx.Exec(`UPDATE review_tasks SET id=lower(hex(randomblob(16))),
   state=CASE WHEN state='stale' THEN 'stale' ELSE 'pending' END,reason='',updated=?
   WHERE project=? AND version=?`, timestamp(), q.project, version)
		if err != nil {
			return err
		}
		return q.journalReview(version, 1, "退回草稿，保留分工并重置评审结论", "")
	case "review":
		return q.journalReview(version, 0, "提交评审", "")
	}
	return bad("无效的评审状态")
}

func listReviews(q *request) (any, error) {
	var b reviewBoard
	if err := q.tx.QueryRow("SELECT version,status FROM projects WHERE id=?", q.project).Scan(&b.Version, &b.Status); err != nil {
		return nil, err
	}
	round, err := q.reviewRound(b.Version)
	if err != nil {
		return nil, err
	}
	b.Round = round
	rows, err := q.tx.Query(`SELECT t.id,t.role,t.user_id,u.name,t.state,t.reason,t.updated,t.user_id=?
 FROM review_tasks t JOIN users u ON u.id=t.user_id
 WHERE t.project=? AND t.version=? ORDER BY t.rowid`, q.user.ID, q.project, b.Version)
	if err != nil {
		return nil, err
	}
	b.Tasks, err = collect(rows, func(t *reviewTask) error {
		return rows.Scan(&t.ID, &t.Role, &t.UserID, &t.Name, &t.State, &t.Reason, &t.UpdatedAt, &t.Mine)
	})
	if err != nil {
		return nil, err
	}
	before := int64(1<<63 - 1)
	if cursor := q.URL.Query().Get("before"); cursor != "" {
		before, err = strconv.ParseInt(cursor, 10, 64)
		if err != nil || before < 1 {
			return nil, bad("评审记录游标无效")
		}
	}
	const pageSize = 30
	rows, err = q.tx.Query(`SELECT h.id,h.version,h.round,COALESCE(u.name,'系统'),h.via<>'',h.action,h.reason,h.created
 FROM review_history h LEFT JOIN users u ON h.actor=u.id WHERE h.project=? AND h.id<? ORDER BY h.id DESC LIMIT ?`, q.project, before, pageSize+1)
	if err != nil {
		return nil, err
	}
	b.History, err = collect(rows, func(h *reviewRecord) error {
		return rows.Scan(&h.ID, &h.Version, &h.Round, &h.Actor, &h.AI, &h.Action, &h.Reason, &h.CreatedAt)
	})
	if len(b.History) > pageSize {
		b.More = true
		b.History = b.History[:pageSize]
	}
	return b, err
}

func reviewInbox(q *request) (any, error) {
	type item struct {
		ProjectID string `json:"projectId"`
		Title     string `json:"title"`
		Version   int    `json:"version"`
		ID        string `json:"id"`
		Role      string `json:"role"`
		State     string `json:"state"`
		Name      string `json:"name"`
		CreatedAt string `json:"createdAt"`
	}
	rows, err := q.tx.Query(`SELECT p.id,v.title,p.version,t.id,t.role,t.state,u.name,t.updated
 FROM members m JOIN projects p ON p.id=m.project
 JOIN revisions v ON v.project=p.id AND v.version=p.version
 JOIN review_tasks t ON t.project=p.id AND t.version=p.version
 JOIN users u ON u.id=t.user_id WHERE m.user_id=? AND p.status<>'approved' AND
 ((t.user_id=m.user_id AND p.status='review' AND t.state='pending') OR
  (m.role='owner' AND t.state IN ('stale','changes'))) ORDER BY t.updated DESC,t.rowid DESC`, q.user.ID)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(i *item) error {
		return rows.Scan(&i.ProjectID, &i.Title, &i.Version, &i.ID, &i.Role, &i.State, &i.Name, &i.CreatedAt)
	})
}

func (q *request) reviewerName(version int, role, userID, exceptID string) (string, error) {
	if reviewRoles[role] == "" {
		return "", bad("请选择设计、研发或测试评审")
	}
	if userID == "" || userID == q.user.ID {
		return "", bad("请指定负责人以外的项目成员")
	}
	var name string
	var same bool
	err := q.tx.QueryRow(`SELECT u.name,EXISTS(SELECT 1 FROM review_tasks t
 WHERE t.project=m.project AND t.version=? AND t.role=? AND t.user_id=m.user_id AND t.id<>?)
 FROM members m JOIN users u ON u.id=m.user_id WHERE m.project=? AND m.user_id=? AND m.role<>'owner'`,
		version, role, exceptID, q.project, userID).Scan(&name, &same)
	if err != nil {
		return "", err
	}
	if same {
		return "", &problem{409, "该成员已有相同角色的评审任务"}
	}
	return name, nil
}

func (q *request) activeReviewVersion(version int) (string, error) {
	status, err := q.checkVersion(version)
	if err != nil {
		return "", err
	}
	if status == "approved" {
		return "", &problem{409, "已确认的版本不可更改评审安排"}
	}
	return status, nil
}

func assignReview(q *request) (any, error) {
	var in struct {
		BaseVersion  int
		Role, UserID string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if _, err := q.activeReviewVersion(in.BaseVersion); err != nil {
		return nil, err
	}
	name, err := q.reviewerName(in.BaseVersion, in.Role, in.UserID, "")
	if err != nil {
		return nil, err
	}
	id := rand.Text()
	_, err = q.tx.Exec(`INSERT INTO review_tasks(id,project,version,role,user_id,state,updated) VALUES(?,?,?,?,?,'pending',?)`,
		id, q.project, in.BaseVersion, in.Role, in.UserID, timestamp())
	if err != nil {
		return nil, err
	}
	action := fmt.Sprintf("指定 %s 负责%s评审", name, reviewRoles[in.Role])
	return map[string]string{"id": id}, q.reviewEvent(in.BaseVersion, action, "")
}

func (q *request) taskAt(version int) (reviewTask, error) {
	var t reviewTask
	err := q.tx.QueryRow(`SELECT t.id,t.user_id,u.name,t.role,t.state FROM review_tasks t JOIN users u ON t.user_id=u.id
 WHERE t.project=? AND t.version=? AND t.id=?`, q.project, version, q.PathValue("review")).Scan(&t.ID, &t.UserID, &t.Name, &t.Role, &t.State)
	if errors.Is(err, sql.ErrNoRows) {
		return t, reviewChanged
	}
	return t, err
}

func manageReview(q *request) (any, error) {
	var in struct {
		BaseVersion            int
		Action, UserID, Reason string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if _, err := q.activeReviewVersion(in.BaseVersion); err != nil {
		return nil, err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if !validText(in.Reason, 2000) {
		return nil, bad("请填写调整原因，最多 2000 字")
	}
	t, err := q.taskAt(in.BaseVersion)
	if err != nil {
		return nil, err
	}
	label := reviewRoles[t.Role]
	switch in.Action {
	case "remove":
		_, err = q.tx.Exec("DELETE FROM review_tasks WHERE project=? AND version=? AND id=?", q.project, in.BaseVersion, t.ID)
		if err != nil {
			return nil, err
		}
		return nil, q.reviewEvent(in.BaseVersion, fmt.Sprintf("移除 %s 的%s评审", t.Name, label), in.Reason)
	case "reassign":
		if in.UserID == t.UserID && t.State != "stale" {
			return nil, bad("请选择其他评审人")
		}
		name, err := q.reviewerName(in.BaseVersion, t.Role, in.UserID, t.ID)
		if err != nil {
			return nil, err
		}
		id := rand.Text()
		_, err = q.tx.Exec(`UPDATE review_tasks SET user_id=?,id=?,state='pending',reason='',updated=?
   WHERE project=? AND version=? AND id=?`, in.UserID, id, timestamp(), q.project, in.BaseVersion, t.ID)
		if err != nil {
			return nil, err
		}
		action := fmt.Sprintf("将 %s 的%s评审改派给 %s", t.Name, label, name)
		return map[string]string{"id": id}, q.reviewEvent(in.BaseVersion, action, in.Reason)
	default:
		return nil, bad("请选择改派或移除评审")
	}
}

func decideReview(q *request) (any, error) {
	var in struct {
		BaseVersion      int
		Decision, Reason string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	status, err := q.activeReviewVersion(in.BaseVersion)
	if err != nil {
		return nil, err
	}
	t, err := q.taskAt(in.BaseVersion)
	if err != nil {
		return nil, err
	}
	if t.UserID != q.user.ID {
		return nil, forbidden
	}
	if status != "review" || t.State != "pending" {
		return nil, reviewChanged
	}
	// A collaborating editor can be looking at a working draft instead of
	// the immutable version another reviewer sees. Do not record a vote
	// until everyone is reviewing the same document and canvas.
	if pending, err := q.livePending(in.BaseVersion); err != nil {
		return nil, err
	} else if pending {
		return nil, &problem{409, "共享文档有未保存的更改，请联系编辑者保存后再评审"}
	}
	if pending, err := q.canvasPending(); err != nil {
		return nil, err
	} else if pending {
		return nil, &problem{409, "共享画布有未保存的更改，请联系编辑者保存后再评审"}
	}
	if in.Decision != "accepted" && in.Decision != "changes" {
		return nil, bad("请选择通过或要求修改")
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if utf8.RuneCountInString(in.Reason) > 2000 || strings.ContainsRune(in.Reason, 0) || in.Decision == "changes" && in.Reason == "" {
		return nil, bad("要求修改时请填写原因，评审意见最多 2000 字")
	}
	_, err = q.tx.Exec(`UPDATE review_tasks SET state=?,reason=?,updated=? WHERE project=? AND version=? AND id=?`,
		in.Decision, in.Reason, timestamp(), q.project, in.BaseVersion, t.ID)
	if err != nil {
		return nil, err
	}
	result := "通过"
	if in.Decision == "changes" {
		result = "要求修改"
	}
	return nil, q.reviewEvent(in.BaseVersion, reviewRoles[t.Role]+"评审"+result, in.Reason)
}
