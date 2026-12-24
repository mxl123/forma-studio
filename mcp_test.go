package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpTransport struct {
	base  http.RoundTripper
	token string
}

func (t mcpTransport) RoundTrip(r *http.Request) (*http.Response, error) {
	r = r.Clone(r.Context())
	r.Header.Set("Authorization", "Bearer "+t.token)
	return t.base.RoundTrip(r)
}

// Exercise real MCP HTTP requests through a TLS-terminating reverse proxy,
// including requests with public Host and no Origin from native AI clients.
func TestMCPHandoff(t *testing.T) {
	t.Setenv("FORMA_REGISTRATION_CODE", "")
	s, err := openStore(filepath.Join(t.TempDir(), "mcp.db"), true)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	origin, _ := url.Parse("https://studio.example.test")
	app := router(s, origin, fstest.MapFS{})
	backend := httptest.NewServer(app)
	defer backend.Close()
	target, _ := url.Parse(backend.URL)
	proxy := httptest.NewTLSServer(&httputil.ReverseProxy{Rewrite: func(p *httputil.ProxyRequest) {
		p.SetURL(target)
		p.Out.Host = origin.Host
	}})
	defer proxy.Close()

	var cookie *http.Cookie
	browser := func(method, path string, input any) string {
		t.Helper()
		raw, err := json.Marshal(input)
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest(method, origin.String()+"/api"+path, bytes.NewReader(raw))
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("Origin", origin.String())
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("%s %s: %d %s", method, path, w.Code, w.Body)
		}
		if cookie == nil {
			cookie = w.Result().Cookies()[0]
		}
		return w.Body.String()
	}
	parse := func(value string) mcpObject {
		t.Helper()
		var obj mcpObject
		if err := json.Unmarshal([]byte(value), &obj); err != nil {
			t.Fatal(err)
		}
		return obj
	}
	browser("POST", "/register", mcpObject{"name": "负责人", "password": "test-password"})
	const img = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/IssHZwAAAABJRU5ErkJggg=="
	design := parse(`{"pages":[{"id":"home","name":"首页","width":390,"height":844,"device":"app","elements":[{"id":"photo","type":"image","x":5,"y":5,"w":50,"h":100,"src":"` + img + `"}]},{"id":"next","name":"详情","width":390,"height":844,"device":"app","elements":[]}]}`)
	project := parse(browser("POST", "/projects", mcpObject{"title": "测试交接", "kind": "app", "document": "支付超时可重试", "design": design}))
	path := "/projects/" + project["id"].(string)
	connect := func(path, scope string) *mcp.ClientSession {
		t.Helper()
		raw := browser("POST", path+"/tokens", mcpObject{"name": "AI", "days": 1, "scope": scope})
		token := parse(raw)["token"].(string)
		client := mcp.NewClient(&mcp.Implementation{Name: "forma-test", Version: "1"}, nil)
		hc := &http.Client{Transport: mcpTransport{proxy.Client().Transport, token}, Timeout: 8 * time.Second}
		session, err := client.Connect(t.Context(), &mcp.StreamableClientTransport{
			Endpoint: proxy.URL + "/mcp", HTTPClient: hc, DisableStandaloneSSE: true, MaxRetries: -1,
		}, nil)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { session.Close() })
		tools, err := session.ListTools(t.Context(), nil)
		if err != nil {
			t.Fatal(err)
		}
		if len(tools.Tools) != map[string]int{"read": 8, "comment": 10, "edit": 12}[scope] {
			t.Fatalf("unexpected %s tool list: %d", scope, len(tools.Tools))
		}
		return session
	}
	invoke := func(c *mcp.ClientSession, name string, args mcpObject) (string, bool) {
		t.Helper()
		out, err := c.CallTool(t.Context(), &mcp.CallToolParams{Name: name, Arguments: args})
		if err != nil {
			return err.Error(), false
		}
		if len(out.Content) == 0 {
			t.Fatal("expected MCP content")
		}
		return out.Content[0].(*mcp.TextContent).Text, !out.IsError
	}
	call := func(c *mcp.ClientSession, name string, args mcpObject) mcpObject {
		t.Helper()
		text, ok := invoke(c, name, args)
		if !ok {
			t.Fatalf("%s failed: %s", name, text)
		}
		if strings.Contains(text, "data:image/") {
			t.Fatal("inline images leaked into model context")
		}
		return parse(text)
	}

	reader, reviewer, editor := connect(path, "read"), connect(path, "comment"), connect(path, "edit")
	if _, ok := invoke(reader, "add_comment", mcpObject{"baseVersion": 1, "body": "禁止", "anchor": mcpObject{"type": "project"}}); ok {
		t.Fatal("read token must not comment")
	}
	if _, ok := invoke(reviewer, "update_project", mcpObject{"baseVersion": 1, "summary": "禁止", "title": "拒绝"}); ok {
		t.Fatal("commenter must not write")
	}
	if _, ok := invoke(editor, "approve", mcpObject{}); ok {
		t.Fatal("approval must not be exposed via MCP")
	}
	if _, ok := invoke(reader, "read_project", mcpObject{"projectId": "other"}); ok {
		t.Fatal("client project override should be rejected")
	}
	if v := call(reader, "design_schema", mcpObject{}); !strings.Contains(v["reference"].(string), "pages") {
		t.Fatal("missing schema")
	}
	if d := call(reader, "read_project", mcpObject{"view": "outline"}); d["document"] != nil || d["design"] == nil {
		t.Fatal("outline view")
	}
	page := call(reader, "read_project", mcpObject{"view": "design", "pageId": "home"})["page"].(mcpObject)
	layer := page["elements"].([]any)[0].(mcpObject)
	if layer["src"] != "forma-image:home:photo" {
		t.Fatal("missing opaque reference")
	}

	call(reviewer, "add_comment", mcpObject{"baseVersion": 1, "anchor": mcpObject{"type": "page", "pageId": "home", "x": 0, "y": 0.25}, "body": "重试哪个操作？"})
	threads := call(reader, "list_threads", mcpObject{"openOnly": true})["threads"].([]any)
	thread := threads[0].(mcpObject)
	if thread["messages"].([]any)[0].(mcpObject)["ai"] != true {
		t.Fatal("missing AI attribution")
	}
	call(editor, "reply_comment", mcpObject{"threadId": thread["id"], "body": "只查询原订单。"})
	call(editor, "update_project", mcpObject{"baseVersion": 1, "summary": "补齐超时状态", "document": "超时仅查询原订单"})
	if msg, ok := invoke(editor, "update_project", mcpObject{"baseVersion": 1, "summary": "过期", "document": "旧内容"}); ok || !strings.Contains(msg, "409") {
		t.Fatal("stale version not rejected", msg)
	}
	if v := call(reader, "read_version", mcpObject{"version": 1, "view": "document"}); v["document"] != "支付超时可重试" || v["design"] != nil {
		t.Fatal("cannot reproduce v1")
	}
	layer["src"] = "forma-image:other:photo"
	if _, ok := invoke(editor, "update_project", mcpObject{"baseVersion": 2, "summary": "引用错误", "page": page}); ok {
		t.Fatal("unknown image ref accepted")
	}
	layer["src"] = "forma-image:home:photo"
	layer["x"] = 18
	saved := call(editor, "update_project", mcpObject{"baseVersion": 2, "summary": "移动图片", "page": page})
	if saved["version"] != float64(3) || saved["status"] != "draft" {
		t.Fatal("revision not saved")
	}
	latest := call(reader, "read_project", mcpObject{})
	if latest["document"] != "超时仅查询原订单" || !strings.Contains(browser("GET", path, nil), img) {
		t.Fatal("partial edits lost prior data")
	}
	newDesign := latest["design"].(mcpObject)
	pages := newDesign["pages"].([]any)
	if len(pages) != 2 || pages[0].(mcpObject)["elements"].([]any)[0].(mcpObject)["x"] != float64(18) {
		t.Fatal("single page edit failed")
	}
	pages[1].(mcpObject)["name"] = "支付结果"
	call(editor, "update_project", mcpObject{"baseVersion": 3, "summary": "调整页面名", "design": newDesign})
	if v := call(reader, "list_versions", mcpObject{"limit": 1, "offset": 1}); v["hasMore"] != true || v["versions"].([]any)[0].(mcpObject)["version"] != float64(3) {
		t.Fatal("history pagination failed")
	}

	// The two projects share the same MCP server instance for their read
	// tools. Neither concurrent reads nor cached client tools can widen ACLs.
	other := parse(browser("POST", "/projects", mcpObject{"title": "独立项目", "kind": "app", "document": "独立说明", "design": design}))
	otherPath := "/projects/" + other["id"].(string)
	owner := cookie
	cookie = nil
	browser("POST", "/register", mcpObject{"name": "协作人", "password": "other-password"})
	guest := cookie
	cookie = owner
	browser("POST", otherPath+"/members", mcpObject{"name": "协作人", "role": "editor"})
	cookie = guest
	secondary := connect(otherPath, "read")
	guestEditor := connect(otherPath, "edit")
	cookie = owner
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		for c, expected := range map[*mcp.ClientSession]any{reader: project["id"], secondary: other["id"]} {
			wg.Go(func() {
				out, err := c.CallTool(t.Context(), &mcp.CallToolParams{Name: "read_project", Arguments: mcpObject{"view": "document"}})
				var row mcpObject
				if err != nil || out.IsError || len(out.Content) == 0 ||
					json.Unmarshal([]byte(out.Content[0].(*mcp.TextContent).Text), &row) != nil || row["id"] != expected {
					t.Errorf("project isolation failed, error %v", err)
				}
			})
		}
	}
	wg.Wait()
	if _, ok := invoke(guestEditor, "reply_comment", mcpObject{"threadId": thread["id"], "body": "不能跨项目回复"}); ok {
		t.Fatal("cross-project reply allowed")
	}
	browser("POST", otherPath+"/members", mcpObject{"name": "协作人", "role": "viewer"})
	if _, ok := invoke(guestEditor, "update_project", mcpObject{"baseVersion": 1, "summary": "已降权", "title": "拒绝"}); ok {
		t.Fatal("role changed but cached tool retained access")
	}
	tools, err := guestEditor.ListTools(t.Context(), nil)
	if err != nil || len(tools.Tools) != 8 {
		t.Fatal("downgraded member's tool list not updated", err)
	}

	var tokens []mcpObject
	if err := json.Unmarshal([]byte(browser("GET", path+"/tokens", nil)), &tokens); err != nil {
		t.Fatal(err)
	}
	for _, token := range tokens {
		browser("DELETE", path+"/tokens/"+token["id"].(string), nil)
	}
	if _, ok := invoke(reader, "read_project", mcpObject{}); ok {
		t.Fatal("token revocation did not take effect for existing client")
	}
	for _, tc := range []struct {
		host, origin string
		code         int
	}{
		{origin.Host, "", 401}, {"other.test", "", 403}, {origin.Host, "https://other.test", 403},
	} {
		r := httptest.NewRequest("POST", origin.String()+"/mcp", strings.NewReader("{}"))
		r.Host = tc.host
		r.Header.Set("Origin", tc.origin)
		r.Header.Set("Content-Type", "application/json")
		r.AddCookie(cookie)
		w := httptest.NewRecorder()
		app.ServeHTTP(w, r)
		if w.Code != tc.code {
			t.Fatalf("want %d for %s %s, got %d", tc.code, tc.host, tc.origin, w.Code)
		}
	}
}
