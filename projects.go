package main

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"
)

type projectInfo struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	Role      string `json:"role"`
	Version   int    `json:"version"`
	Status    string `json:"status"`
	UpdatedAt string `json:"updatedAt"`
	Kind      string `json:"kind"`
}

type projectDetail struct {
	projectInfo
	Document string          `json:"document"`
	Design   json.RawMessage `json:"design"`
	Author   string          `json:"author"`
}

func listProjects(q *request) (any, error) {
	type item struct {
		projectInfo
		Cursor   string `json:"cursor"`
		Archived bool   `json:"archived"`
	}
	// One indexed seek per project using events_by_project(project,id).
	// Reading the cursor requires neither the posts nor the design payload.
	rows, err := q.tx.Query(`SELECT p.id,v.title,m.role,p.version,p.status,p.updated,p.kind,
   COALESCE((SELECT e.id FROM events e WHERE e.project=p.id ORDER BY e.id DESC LIMIT 1),0),
   m.archived FROM projects p
   JOIN members m ON m.project=p.id JOIN revisions v ON v.project=p.id AND v.version=p.version
   WHERE m.user_id=? ORDER BY m.archived,p.updated DESC,p.rowid DESC`, q.user.ID)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(p *item) error {
		return rows.Scan(&p.ID, &p.Title, &p.Role, &p.Version, &p.Status, &p.UpdatedAt, &p.Kind, &p.Cursor, &p.Archived)
	})
}

func setArchived(q *request) (any, error) {
	var in struct{ Archived *bool }
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if in.Archived == nil {
		return nil, bad("请选择是否归档")
	}
	// A private display choice does not mutate project history or publish an event.
	_, err := q.tx.Exec("UPDATE members SET archived=? WHERE project=? AND user_id=?", *in.Archived, q.project, q.user.ID)
	return nil, err
}

func deleteProject(q *request) (any, error) {
	// Clear revision_images first so FK to images never conflicts with cascade order.
	if _, err := q.tx.Exec("DELETE FROM revision_images WHERE project=?", q.project); err != nil {
		return nil, err
	}
	res, err := q.tx.Exec("DELETE FROM projects WHERE id=?", q.project)
	if err != nil {
		return nil, err
	}
	if n, err := res.RowsAffected(); err != nil {
		return nil, err
	} else if n == 0 {
		return nil, missing
	}
	return map[string]any{"deleted": true, "id": q.project}, nil
}

func getProject(q *request) (any, error) {
	n := 0
	if part := q.PathValue("number"); part != "" {
		var err error
		n, err = strconv.Atoi(part)
		if err != nil || n <= 0 {
			return nil, bad("版本号无效")
		}
	}
	return q.readProjectVersion(n, q.tokenID != "" && q.URL.Query().Get("view") == "document")
}

func (q *request) readVersion(n int) (projectDetail, error) {
	return q.readProjectVersion(n, false)
}

func (q *request) readProjectVersion(n int, documentOnly bool) (projectDetail, error) {
	var d projectDetail
	var design string
	d.Role = q.role
	err := q.tx.QueryRow(`SELECT p.id,v.title,v.version,v.status,CASE WHEN ?=0 THEN p.updated ELSE v.created END,
     p.kind,v.document,CASE WHEN ? THEN 'null' ELSE v.design END,u.name FROM projects p
   JOIN revisions v ON v.project=p.id AND v.version=CASE WHEN ?=0 THEN p.version ELSE ? END
   JOIN users u ON u.id=v.author WHERE p.id=?`, n, documentOnly, n, n, q.project).
		Scan(&d.ID, &d.Title, &d.Version, &d.Status, &d.UpdatedAt, &d.Kind, &d.Document, &design, &d.Author)
	d.Design = json.RawMessage(design)
	return d, err
}

// Compare under the writer lock so an intervening edit cannot be overwritten.
func (q *request) checkVersion(base int) (string, error) {
	var current int
	var status string
	if err := q.tx.QueryRow("SELECT version,status FROM projects WHERE id=?", q.project).Scan(&current, &status); err != nil {
		return "", err
	}
	if base != current {
		return "", conflict
	}
	return status, nil
}

type change struct {
	Title        string
	Design       json.RawMessage
	Document     *string
	reusedCanvas bool
}

func (c *change) validateText() error {
	c.Title = strings.TrimSpace(c.Title)
	if !validText(c.Title, 100) {
		return bad("项目名需要 1–100 个字符")
	}
	if c.Document == nil || len(*c.Document) > 512<<10 || strings.ContainsRune(*c.Document, 0) {
		return bad("请提供 Markdown 字符串，最大为 512 KiB")
	}
	return nil
}

func (c *change) validateSave(reuse bool, revision *int, baseVersion int) error {
	if !reuse {
		return c.validateAt(baseVersion)
	}
	if c.Design != nil || revision == nil || *revision < 0 {
		return bad("引用已同步画布时必须提供画布序号并省略设计内容")
	}
	return c.validateText()
}

func (c *change) validate() error {
	return c.validateAt(0)
}

func (c *change) validateAt(baseVersion int) error {
	if err := c.validateText(); err != nil {
		return err
	}
	if len(c.Design) > 6<<20 {
		return bad("原型大小不能超过 6 MiB")
	}
	if err := validateDesignAt(c.Design, baseVersion); err != nil {
		return bad(err.Error())
	}
	return nil
}

func createProject(q *request) (any, error) {
	var in struct {
		change
		Kind  string
		Files map[string]string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if in.Kind != "app" && in.Kind != "web" && in.Kind != "h5" {
		return nil, bad("请选择 App、H5 或 Web")
	}
	if err := in.validate(); err != nil {
		return nil, err
	}
	q.project = rand.Text()
	q.role = "owner"
	at := timestamp()
	_, err := q.tx.Exec("INSERT INTO projects(id,kind,version,status,updated) VALUES(?,?,1,'draft',?)", q.project, in.Kind, at)
	if err != nil {
		return nil, err
	}
	_, err = q.tx.Exec("INSERT INTO members(project,user_id,role) VALUES(?,?,'owner')", q.project, q.user.ID)
	if err != nil {
		return nil, err
	}
	if err := q.importImages(&in.change, in.Files); err != nil {
		return nil, err
	}
	return q.insertRevision(in.change, 1, "创建项目", at)
}

func saveProject(q *request) (any, error) {
	var in struct {
		change
		BaseVersion     int
		Summary         string
		LiveRevision    *int
		CanvasRevision  *int
		UseSyncedCanvas bool
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	if _, err := q.checkVersion(in.BaseVersion); err != nil {
		return nil, err
	}
	if err := in.validateSave(in.UseSyncedCanvas, in.CanvasRevision, in.BaseVersion); err != nil {
		return nil, err
	}
	if err := q.commitLive(in.BaseVersion, *in.Document, in.LiveRevision); err != nil {
		return nil, err
	}
	if err := q.commitCanvas(in.BaseVersion, &in.change, in.CanvasRevision, in.UseSyncedCanvas); err != nil {
		return nil, err
	}
	in.Summary = strings.TrimSpace(in.Summary)
	if utf8.RuneCountInString(in.Summary) > 500 || strings.ContainsRune(in.Summary, 0) {
		return nil, bad("版本说明不得超过 500 字")
	}
	if in.Summary == "" {
		in.Summary = "更新项目"
	}
	at := timestamp()
	_, err := q.tx.Exec("UPDATE projects SET version=version+1,status='draft',updated=? WHERE id=?", at, q.project)
	if err != nil {
		return nil, err
	}
	return q.insertRevision(in.change, in.BaseVersion+1, in.Summary, at)
}

func (q *request) insertRevision(c change, n int, note, at string) (any, error) {
	_, err := q.tx.Exec(`INSERT INTO revisions(project,version,title,document,design,status,author,via,note,created)
   VALUES(?,?,?,?,?,'draft',?,?,?,?)`, q.project, n, c.Title, *c.Document, string(c.Design), q.user.ID, q.tokenID, note, at)
	if err != nil {
		return nil, err
	}
	if err := q.pinImages(c, n); err != nil {
		return nil, err
	}
	if err := q.inheritReviews(n); err != nil {
		return nil, err
	}
	if err := q.event(fmt.Sprintf("保存版本 v%d", n)); err != nil {
		return nil, err
	}
	return q.readProjectVersion(n, c.reusedCanvas)
}

func listVersions(q *request) (any, error) {
	type rev struct {
		Status    string `json:"status"`
		AI        bool   `json:"ai"`
		Version   int    `json:"version"`
		Title     string `json:"title"`
		Author    string `json:"author"`
		Summary   string `json:"summary"`
		CreatedAt string `json:"createdAt"`
	}
	rows, err := q.tx.Query(`SELECT v.version,v.title,u.name,v.note,v.created,v.status,v.via<>'' FROM revisions v JOIN users u ON u.id=v.author
   WHERE v.project=? ORDER BY v.version DESC`, q.project)
	if err != nil {
		return nil, err
	}
	return collect(rows, func(v *rev) error {
		return rows.Scan(&v.Version, &v.Title, &v.Author, &v.Summary, &v.CreatedAt, &v.Status, &v.AI)
	})
}

func setStatus(q *request) (any, error) {
	var in struct {
		BaseVersion int
		Status      string
	}
	if err := decode(q.Request, &in); err != nil {
		return nil, err
	}
	current, err := q.checkVersion(in.BaseVersion)
	if err != nil {
		return nil, err
	}
	var action string
	switch {
	case in.Status == "review" && current == "draft":
		action = "提交评审"
	case in.Status == "approved" && current == "review":
		if q.role != "owner" {
			return nil, forbidden
		}
		var open bool
		if err := q.tx.QueryRow("SELECT EXISTS(SELECT 1 FROM threads WHERE project=? AND resolved=0)", q.project).Scan(&open); err != nil {
			return nil, err
		}
		if open {
			return nil, &problem{409, "请先解决所有待处理的讨论"}
		}
		action = "确认交付"
	case in.Status == "draft" && current == "review":
		action = "退回草稿"
	default:
		return nil, &problem{409, "状态已变化，请刷新后重试"}
	}
	if in.Status != "draft" {
		if pending, err := q.livePending(in.BaseVersion); err != nil {
			return nil, err
		} else if pending {
			return nil, staleLive
		}
		if pending, err := q.canvasPending(); err != nil {
			return nil, err
		} else if pending {
			return nil, staleCanvas
		}
	}
	if err := q.reviewTransition(in.BaseVersion, in.Status); err != nil {
		return nil, err
	}
	if _, err = q.tx.Exec("UPDATE projects SET status=?,updated=? WHERE id=?", in.Status, timestamp(), q.project); err != nil {
		return nil, err
	}
	if _, err = q.tx.Exec("UPDATE revisions SET status=? WHERE project=? AND version=?", in.Status, q.project, in.BaseVersion); err != nil {
		return nil, err
	}
	if err = q.event(fmt.Sprintf("%s v%d", action, in.BaseVersion)); err != nil {
		return nil, err
	}
	return q.readVersion(0)
}
