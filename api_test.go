package main

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type apiFixture struct {
	t      testing.TB
	s      *store
	h      http.Handler
	dbPath string
}
type apiClient struct {
	*apiFixture
	cookie *http.Cookie
	bearer string
}
type obj = map[string]any

func newAPIFixture(t testing.TB, secure bool) *apiFixture {
	t.Helper()
	f := &apiFixture{t: t, dbPath: filepath.Join(t.TempDir(), "db #1", "forma.sqlite")}
	f.open(secure)
	t.Cleanup(func() { f.s.Close() })
	return f
}
func (f *apiFixture) open(secure bool) {
	var err error
	f.s, err = openStore(f.dbPath, secure)
	if err != nil {
		f.t.Fatal(err)
	}
	f.h = f.s.api()
}
func (f *apiFixture) register(name string) apiClient {
	c := apiClient{apiFixture: f}
	result := c.expect("POST", "/register", obj{"name": name, "password": "sample-password", "code": f.s.registrationCode}, 200)
	c.cookie = result.Result().Cookies()[0]
	return c
}
func (c apiClient) send(method, path string, body any) *httptest.ResponseRecorder {
	encoded, err := json.Marshal(body)
	if err != nil {
		panic(err)
	}
	if body == nil {
		encoded = nil
	}
	r := httptest.NewRequest(method, "/api"+path, strings.NewReader(string(encoded)))
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	if c.bearer != "" {
		r.Header.Set("Authorization", "Bearer "+c.bearer)
	}
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	return w
}
func (c apiClient) expect(method, path string, body any, status int) *httptest.ResponseRecorder {
	c.t.Helper()
	w := c.send(method, path, body)
	if w.Code != status {
		c.t.Fatalf("%s %s expected %d, received %d: %.160s", method, path, status, w.Code, w.Body.String())
	}
	if w.Header().Get("Cache-Control") != "no-store" || !json.Valid(w.Body.Bytes()) {
		c.t.Fatalf("invalid response %s %s", method, path)
	}
	return w
}
func (c apiClient) read(method, path string, body any) obj {
	c.t.Helper()
	var result obj
	if err := json.Unmarshal(c.expect(method, path, body, 200).Body.Bytes(), &result); err != nil {
		c.t.Fatal(err)
	}
	return result
}
func (c apiClient) list(path string) []obj {
	c.t.Helper()
	var result []obj
	if err := json.Unmarshal(c.expect("GET", path, nil, 200).Body.Bytes(), &result); err != nil || result == nil {
		c.t.Fatalf("%s expected a JSON array: %v", path, err)
	}
	return result
}
func testDesign() obj {
	return obj{"pages": []obj{{"id": "p1", "name": "主页", "device": "app", "width": 390, "height": 844, "elements": []obj{}}}}
}
func (c apiClient) project(title string) string {
	return "/projects/" + c.read("POST", "/projects", obj{"title": title, "kind": "app", "document": "# 产品", "design": testDesign()})["id"].(string)
}
func apiChange(base int) obj {
	return obj{"baseVersion": base, "title": "新设计", "document": "# 需求", "design": testDesign(), "summary": "更新首页"}
}

func TestCancelledProjectRead(t *testing.T) {
	f := newAPIFixture(t, false)
	member := f.register("评审读者")
	path := member.project("取消加载")
	read := func(disconnect, scanning bool) (int, error) {
		ctx, cancel := context.WithCancel(t.Context())
		defer cancel()
		r := httptest.NewRequestWithContext(ctx, "GET", "/api"+path, nil)
		r.AddCookie(member.cookie)
		r.SetPathValue("id", strings.TrimPrefix(path, "/projects/"))
		data, err := f.s.dispatch(r, "viewer", false, func(q *request) (any, error) {
			if scanning {
				rows, err := q.tx.Query("SELECT 1")
				if err != nil || !rows.Next() {
					t.Fatal("failed to open row", err)
				}
				// Pin the point at which request cancellation closes the rows.
				if err := rows.Close(); err != nil {
					t.Fatal(err)
				}
				if disconnect {
					cancel()
				}
				var n int
				return nil, rows.Scan(&n)
			}
			if disconnect {
				cancel()
			}
			// Ensure the transaction has ended before dispatch tries to commit,
			// regardless of whether database/sql's cancellation goroutine won.
			if err := q.tx.Rollback(); err != nil && !errors.Is(err, sql.ErrTxDone) {
				t.Fatal(err)
			}
			return "must not be returned", nil
		})
		if data != nil {
			t.Fatal("returned data from aborted read")
		}
		w := httptest.NewRecorder()
		respond(w, data, err)
		return w.Code, err
	}
	if code, err := read(true, true); code != http.StatusRequestTimeout || !errors.Is(err, context.Canceled) {
		t.Fatal(code, err)
	}
	if code, err := read(false, true); code != http.StatusInternalServerError {
		t.Fatal(code, err)
	}
	if code, err := read(true, false); code != http.StatusRequestTimeout || !errors.Is(err, context.Canceled) {
		t.Fatal(code, err)
	}
	if code, err := read(false, false); code != http.StatusInternalServerError || !errors.Is(err, sql.ErrTxDone) {
		t.Fatal(code, err)
	}
	member.expect("GET", path, nil, 200)
}
func (c apiClient) token(path, scope string) apiClient {
	return apiClient{apiFixture: c.apiFixture, bearer: c.read("POST", path+"/tokens", obj{"name": "单测", "scope": scope, "days": 7})["token"].(string)}
}

func TestAPISessionRegistrationAndRestart(t *testing.T) {
	t.Setenv("FORMA_REGISTRATION_CODE", "test-invitation-code")
	f := newAPIFixture(t, true)
	anon := apiClient{apiFixture: f}
	anon.expect("GET", "/me", nil, 401)
	anon.expect("POST", "/register", obj{"name": "Amy", "password": "sample-password"}, 403)
	anon.expect("POST", "/register", obj{"name": "Amy", "password": "short"}, 400)
	anon.expect("POST", "/register", obj{"name": "Amy", "password": strings.Repeat("长", 25)}, 400)
	c := f.register("Amy")
	if c.cookie.Name != "__Host-forma" || !c.cookie.HttpOnly || !c.cookie.Secure || c.cookie.SameSite != http.SameSiteLaxMode {
		t.Fatal("insecure cookie")
	}
	anon.expect("POST", "/register", obj{"name": "AMY", "password": "sample-password", "code": f.s.registrationCode}, 409)
	if c.read("GET", "/me", nil)["name"] != "Amy" {
		t.Fatal("wrong identity")
	}
	path := c.project("保存")
	if err := f.s.Close(); err != nil {
		t.Fatal(err)
	}
	f.open(true)
	c.expect("GET", path, nil, 200)
	c.expect("POST", "/logout", obj{}, 200)
	c.expect("GET", "/me", nil, 401)
	anon.expect("POST", "/login", obj{"name": "Amy", "password": "wrong-password"}, 401)
	r := anon.expect("POST", "/login", obj{"name": "amy", "password": "sample-password"}, 200)
	c.cookie = r.Result().Cookies()[0]
	c.expect("GET", path, nil, 200)
	if _, err := f.s.db.Exec("UPDATE sessions SET expires=0"); err != nil {
		t.Fatal(err)
	}
	c.expect("GET", path, nil, 401)
	var l authLimiter
	for i := 0; i < 12; i++ {
		if !l.take("test", "Amy") {
			t.Fatal("premature limit")
		}
	}
	if l.take("elsewhere", "amy") {
		t.Fatal("account limit missing")
	}
	l.until = time.Now().Add(-time.Second)
	if !l.take("test", "Amy") {
		t.Fatal("limit did not expire")
	}
}

func TestAPIIsolationAndApproval(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, dev := f.register("产品"), f.register("开发")
	path := owner.project("待评审")
	hidden := owner.project("保密")
	if len(dev.list("/projects")) != 0 {
		t.Fatal("private project visible")
	}
	for _, suffix := range []string{"", "/versions", "/versions/1", "/threads", "/members", "/shares", "/tokens", "/events"} {
		dev.expect("GET", path+suffix, nil, 404)
	}
	grant := func(role string) { owner.expect("POST", path+"/members", obj{"name": "开发", "role": role}, 200) }
	grant("viewer")
	if len(dev.list("/projects")) != 1 {
		t.Fatal("membership isolation")
	}
	dev.expect("GET", path, nil, 200)
	dev.expect("PUT", path, apiChange(1), 403)
	dev.expect("POST", path+"/threads", obj{}, 403)
	dev.expect("POST", path+"/members", obj{}, 403)
	dev.expect("POST", path+"/tokens", obj{"name": "token", "scope": "comment", "days": 7}, 403)
	dev.expect("GET", hidden, nil, 404)
	grant("commenter")
	anchor := obj{"type": "page", "pageId": "p1", "x": 0.0, "y": 0.65}
	start := obj{"baseVersion": 1, "anchor": anchor, "body": "请补充空状态"}
	anchor["x"] = -1
	dev.expect("POST", path+"/threads", start, 400)
	anchor["x"] = 0
	anchor["pageId"] = "bad"
	dev.expect("POST", path+"/threads", start, 400)
	anchor["pageId"] = "p1"
	start["body"] = " "
	dev.expect("POST", path+"/threads", start, 400)
	if len(owner.list(path+"/threads")) != 0 {
		t.Fatal("invalid post persisted")
	}
	start["body"] = "请补充空状态"
	dev.expect("POST", path+"/threads", start, 200)
	id := owner.list(path + "/threads")[0]["id"].(string)
	thread := path + "/threads/" + id
	owner.expect("POST", hidden+"/threads/"+id+"/reply", obj{"body": "越权"}, 404)
	dev.expect("POST", thread+"/resolve", obj{"resolved": true}, 403)
	grant("editor")
	dev.expect("POST", path+"/status", obj{"baseVersion": 1, "status": "review"}, 200)
	approve := obj{"baseVersion": 1, "status": "approved"}
	owner.expect("POST", path+"/status", approve, 409)
	owner.expect("POST", thread+"/reply", obj{"body": "已补充"}, 200)
	owner.expect("POST", thread+"/resolve", obj{"resolved": true}, 200)
	dev.expect("POST", thread+"/reply", obj{"body": "追加"}, 409)
	dev.expect("POST", thread+"/resolve", obj{"resolved": false}, 200)
	if d := dev.list(path + "/threads")[0]; d["resolved"] != false || len(d["messages"].([]any)) != 2 {
		t.Fatalf("bad thread %v", d)
	}
	dev.expect("POST", thread+"/resolve", obj{"resolved": true}, 200)
	dev.expect("POST", path+"/status", approve, 403)
	owner.expect("POST", path+"/status", approve, 200)
	owner.expect("POST", path+"/status", obj{"baseVersion": 1, "status": "draft"}, 409)
	d := dev.read("PUT", path, apiChange(1))
	if d["version"] != 2.0 || d["status"] != "draft" || d["author"] != "开发" {
		t.Fatalf("bad revision %v", d)
	}
	dev.expect("POST", path+"/threads", start, 409)
	if d := owner.read("GET", path+"/versions/1", nil); d["status"] != "approved" || d["document"] != "# 产品" {
		t.Fatalf("mutated v1 %v", d)
	}
	if versions := owner.list(path + "/versions"); len(versions) != 2 || versions[0]["summary"] != "更新首页" || versions[1]["status"] != "approved" || versions[0]["ai"] != false {
		t.Fatal("bad revision history")
	}
}

func TestAPISharePinsSnapshot(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("分享者")
	path := owner.project("冻结")
	anon := apiClient{apiFixture: f}
	share := path + "/shares"
	owner.expect("POST", share, obj{"days": 0, "baseVersion": 1}, 400)
	token := owner.read("POST", share, obj{"days": 7, "baseVersion": 1})["token"].(string)
	owner.expect("POST", path+"/status", obj{"baseVersion": 1, "status": "review"}, 200)
	owner.expect("PUT", path, apiChange(1), 200)
	owner.expect("POST", share, obj{"days": 7, "baseVersion": 1}, 409)
	if w := anon.send("HEAD", "/shared/"+token, nil); w.Code != 200 || w.Body.Len() != 0 {
		t.Fatal("shared HEAD must be metadata only")
	}
	d := anon.read("GET", "/shared/"+token, nil)
	if d["version"] != 1.0 || d["title"] != "冻结" || d["status"] != "draft" || d["author"] != "" || d["role"] != "viewer" {
		t.Fatalf("snapshot changed %v", d)
	}
	anon.expect("GET", path, nil, 401)
	items := owner.list(share)
	if len(items) != 1 || items[0]["token"] != nil {
		t.Fatal("token exposed")
	}
	owner.expect("DELETE", share+"/"+items[0]["id"].(string), nil, 200)
	anon.expect("GET", "/shared/"+token, nil, 404)
	if w := anon.send("HEAD", "/shared/"+token, nil); w.Code != 404 || w.Body.Len() != 0 {
		t.Fatal("invalid share still active")
	}
	token = owner.read("POST", share, obj{"days": 7, "baseVersion": 2})["token"].(string)
	if _, err := f.s.db.Exec("UPDATE shares SET expires=0"); err != nil {
		t.Fatal(err)
	}
	anon.expect("GET", "/shared/"+token, nil, 404)
	if w := anon.send("HEAD", "/shared/"+token, nil); w.Code != 404 || w.Body.Len() != 0 {
		t.Fatal("invalid share still active")
	}
}

func TestAPIMCPTokenRestrictions(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor := f.register("产品"), f.register("研发")
	path := owner.project("协作")
	other := owner.project("其他")
	grant := func(role string) { owner.expect("POST", path+"/members", obj{"name": "研发", "role": role}, 200) }
	grant("editor")
	read, comment, edit := editor.token(path, "read"), editor.token(path, "comment"), editor.token(path, "edit")
	read.expect("GET", path, nil, 200)
	read.expect("POST", path+"/threads", obj{}, 403)
	comment.expect("PUT", path, apiChange(1), 403)
	comment.expect("POST", path+"/threads", obj{"baseVersion": 1, "anchor": obj{"type": "document", "quote": "产品"}, "body": "验收条件？"}, 200)
	id := editor.list(path + "/threads")[0]["id"].(string)
	edit.expect("POST", path+"/threads/"+id+"/reply", obj{"body": "见第二版"}, 200)
	edit.expect("POST", path+"/threads/"+id+"/resolve", obj{"resolved": true}, 403)
	edit.expect("PUT", path, apiChange(1), 200)
	if owner.list(path + "/events")[0]["ai"] != true {
		t.Fatal("missing AI event attribution")
	}
	for _, m := range owner.list(path + "/threads")[0]["messages"].([]any) {
		if m.(obj)["ai"] != true || m.(obj)["author"] != "研发" {
			t.Fatal("missing AI comment attribution")
		}
	}
	for _, suffix := range []string{"members", "tokens", "events", "shares"} {
		edit.expect("GET", path+"/"+suffix, nil, 403)
	}
	edit.expect("POST", path+"/status", obj{"baseVersion": 2, "status": "review"}, 403)
	edit.expect("GET", "/projects", nil, 403)
	edit.expect("GET", other, nil, 401)
	tokens := editor.list(path + "/tokens")
	if len(tokens) != 3 || len(owner.list(path+"/tokens")) != 0 {
		t.Fatal("personal tokens not private")
	}
	owner.expect("DELETE", path+"/tokens/"+tokens[2]["id"].(string), nil, 404)
	editor.expect("DELETE", path+"/tokens/"+tokens[2]["id"].(string), nil, 200)
	read.expect("GET", path, nil, 401)
	grant("viewer")
	edit.expect("PUT", path, apiChange(2), 403)
	if project, role, ok := f.s.mcpAuth(edit.bearer); !ok || role != "viewer" || !strings.HasSuffix(path, project) {
		t.Fatal("effective permission not reduced")
	}
	editorID := editor.read("GET", "/me", nil)["id"].(string)
	owner.expect("DELETE", path+"/members/"+editorID, nil, 200)
	editor.expect("GET", path, nil, 404)
	grant("editor")
	if _, _, ok := f.s.mcpAuth(edit.bearer); ok {
		t.Fatal("old credentials revived")
	}
	edit.expect("GET", path, nil, 401)
	token := editor.token(path, "edit")
	if _, err := f.s.db.Exec("UPDATE tokens SET expires=0"); err != nil {
		t.Fatal(err)
	}
	token.expect("GET", path, nil, 401)
}

func TestAPIConcurrentSaves(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("并发")
	path := owner.project("首页")
	const contenders = 12
	results := make(chan int, contenders)
	for i := 0; i < contenders; i++ {
		go func() {
			data := apiChange(1)
			data["title"] = fmt.Sprintf("保存%d", i)
			results <- owner.send("PUT", path, data).Code
		}()
	}
	codes := map[int]int{}
	for range contenders {
		codes[<-results]++
	}
	if codes[200] != 1 || codes[409] != contenders-1 || len(owner.list(path+"/versions")) != 2 {
		t.Fatalf("lost update guard failed %v", codes)
	}
	missing := apiChange(2)
	delete(missing, "document")
	owner.expect("PUT", path, missing, 400)
	invalid := apiChange(2)
	invalid["design"] = obj{"pages": []any{}}
	owner.expect("PUT", path, invalid, 400)
	huge := apiChange(2)
	huge["document"] = strings.Repeat("x", 512<<10+1)
	owner.expect("PUT", path, huge, 400)
	huge["document"] = strings.Repeat("x", 8<<20)
	owner.expect("PUT", path, huge, 413)
	if _, err := f.s.db.Exec("CREATE TRIGGER simulate_failure BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'cannot record audit'); END"); err != nil {
		t.Fatal(err)
	}
	owner.expect("PUT", path, apiChange(2), 500)
	if len(owner.list(path+"/versions")) != 2 {
		t.Fatal("unaudited revision committed")
	}
}

// Benchmarks include the in-process HTTP request, JSON coding, authentication,
// project ACL, SQL and (for saves) a durable transaction with an audit record.
// They do not measure the network, TLS, rendering, or password verification.
func BenchmarkAPIProjectRead(b *testing.B) {
	f := newAPIFixture(b, false)
	c := f.register("bench")
	path := c.project("首页")
	edit := apiChange(1)
	edit["document"] = strings.Repeat("a", 8<<10)
	c.expect("PUT", path, edit, 200)
	b.ReportAllocs()
	b.ResetTimer()
	b.RunParallel(func(p *testing.PB) {
		for p.Next() {
			if w := c.send("GET", path, nil); w.Code != 200 {
				b.Errorf("read failed: %d", w.Code)
				return
			}
		}
	})
}
func BenchmarkAPIProjectSave(b *testing.B) {
	f := newAPIFixture(b, false)
	c := f.register("bench")
	path := c.project("首页")
	edit := apiChange(1)
	edit["document"] = strings.Repeat("a", 8<<10)
	base := 1
	b.ReportAllocs()
	for b.Loop() {
		edit["baseVersion"] = base
		if w := c.send("PUT", path, edit); w.Code != 200 {
			b.Fatalf("save failed: %d", w.Code)
		}
		base++
	}
}

func TestAPIPasswordRevokesEverySessionAndPersonalToken(t *testing.T) {
	f := newAPIFixture(t, false)
	a, b := f.register("owner"), f.register("editor")
	anon := apiClient{apiFixture: f}
	path, other := a.project("协作"), a.project("私有")
	a.expect("POST", path+"/members", obj{"name": "editor", "role": "editor"}, 200)
	share := a.read("POST", path+"/shares", obj{"days": 3, "baseVersion": 1})
	first, second, independent := a.token(path, "edit"), a.token(other, "read"), b.token(path, "comment")
	login := obj{"name": "owner", "password": "sample-password"}
	session := anon.expect("POST", "/login", login, 200).Result().Cookies()[0]
	secondBrowser := apiClient{apiFixture: f, cookie: session}
	update := obj{"currentPassword": "bad-password", "newPassword": "new-password"}
	a.expect("POST", "/password", update, 403)
	first.expect("POST", "/password", update, 403)
	secondBrowser.expect("GET", path, nil, 200)
	first.expect("GET", path, nil, 200)
	update["currentPassword"] = "sample-password"
	update["newPassword"] = "sample-password"
	a.expect("POST", "/password", update, 400)
	update["newPassword"] = "new-password"
	if c := a.expect("POST", "/password", update, 200).Result().Cookies()[0]; c.MaxAge != -1 {
		t.Fatal("password change did not clear session cookie")
	}
	a.expect("GET", "/me", nil, 401)
	secondBrowser.expect("GET", "/me", nil, 401)
	first.expect("GET", path, nil, 401)
	second.expect("GET", other, nil, 401)
	independent.expect("GET", path, nil, 200)
	anon.expect("GET", "/shared/"+share["token"].(string), nil, 200)
	anon.expect("POST", "/login", login, 401)
	login["password"] = "new-password"
	anon.expect("POST", "/login", login, 200)
}

func TestAPIPersonalArchiveAndActivityCursor(t *testing.T) {
	f := newAPIFixture(t, false)
	a, b := f.register("owner"), f.register("reader")
	older := a.project("旧稿")
	path := a.project("新稿")
	cursor := func(c apiClient) string {
		t.Helper()
		for _, row := range c.list("/projects") {
			if path == "/projects/"+row["id"].(string) {
				return row["cursor"].(string)
			}
		}
		t.Fatal("missing project")
		return ""
	}
	latest := cursor(a)
	if latest == "" || latest == "0" {
		t.Fatal("missing creation event")
	}
	advanced := func() {
		t.Helper()
		now := cursor(a)
		if now == latest {
			t.Fatal("activity did not advance")
		}
		latest = now
	}
	archive := path + "/archive"
	b.expect("POST", archive, obj{"archived": true}, 404)
	a.expect("POST", path+"/members", obj{"name": "reader", "role": "viewer"}, 200)
	advanced()
	b.expect("POST", archive, obj{}, 400)
	b.expect("POST", archive, obj{"archived": true, "userId": "owner"}, 400)
	b.expect("POST", archive, obj{"archived": true}, 200)
	if row := b.list("/projects")[0]; row["archived"] != true || row["cursor"] != latest {
		t.Fatal("archive did not remain private")
	}
	if row := a.list("/projects")[0]; row["archived"] != false || row["cursor"] != latest {
		t.Fatal("another member's archive leaked")
	}
	b.expect("GET", path, nil, 200)
	b.token(path, "read").expect("POST", archive, obj{"archived": false}, 403)
	advanced()
	a.expect("POST", archive, obj{"archived": true}, 200)
	if list := a.list("/projects"); "/projects/"+list[0]["id"].(string) != older || list[1]["archived"] != true {
		t.Fatalf("archive ordering %v", list)
	}
	a.expect("POST", archive, obj{"archived": false}, 200)
	if d := a.read("GET", path, nil); d["archived"] != nil || d["cursor"] != nil {
		t.Fatal("list-only fields leaked")
	}
	a.expect("POST", path+"/threads", obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "评审"}, 200)
	advanced()
	thread := path + "/threads/" + a.list(path + "/threads")[0]["id"].(string)
	a.expect("POST", thread+"/reply", obj{"body": "回复"}, 200)
	advanced()
	for _, state := range []bool{true, false} {
		a.expect("POST", thread+"/resolve", obj{"resolved": state}, 200)
		advanced()
	}
	a.expect("POST", path+"/status", obj{"baseVersion": 1, "status": "review"}, 200)
	advanced()
	a.expect("PUT", path, apiChange(1), 200)
	advanced()
	if cursor(b) != latest {
		t.Fatal("archived members lost project activity")
	}
	// Simulate upgrading the previous development schema with existing data.
	if _, err := f.s.db.Exec("ALTER TABLE members DROP COLUMN archived; PRAGMA user_version=1;"); err != nil {
		t.Fatal(err)
	}
	if err := f.s.Close(); err != nil {
		t.Fatal(err)
	}
	f.open(false)
	if row := b.list("/projects")[0]; row["archived"] != false || row["cursor"] != latest {
		t.Fatal("migration lost existing data")
	}
}

func TestDeleteProject(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("删除负责人")
	editor := f.register("删除编辑者")
	outsider := f.register("外部用户")

	path := owner.project("待删除项目")
	owner.expect("POST", path+"/members", obj{"name": "删除编辑者", "role": "editor"}, 200)
	shareToken := owner.read("POST", path+"/shares", obj{"baseVersion": 1, "days": 7})["token"].(string)

	// Non-owners and MCP tokens cannot delete the project.
	outsider.expect("DELETE", path, nil, 404)
	editor.expect("DELETE", path, nil, 403)
	owner.token(path, "edit").expect("DELETE", path, nil, 403)

	// Owner can permanently delete the project, cascading shares & membership.
	owner.expect("DELETE", path, nil, 200)
	owner.expect("GET", path, nil, 404)
	if len(owner.list("/projects")) != 0 || len(editor.list("/projects")) != 0 {
		t.Fatal("deleted project still listed")
	}
	outsider.expect("GET", "/shared/"+shareToken, nil, 404)
}
