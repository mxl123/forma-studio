package main

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpProbe struct {
	t      *testing.T
	client *mcp.ClientSession
}

func newMCPProbe(t *testing.T, token apiClient) mcpProbe {
	t.Helper()
	server := httptest.NewServer(mcpHandler(token.s, token.h))
	t.Cleanup(server.Close)
	hc := &http.Client{Transport: mcpTransport{server.Client().Transport, token.bearer}, Timeout: 8 * time.Second}
	client := mcp.NewClient(&mcp.Implementation{Name: "forma-scenario-test", Version: "1"}, nil)
	session, err := client.Connect(t.Context(), &mcp.StreamableClientTransport{
		Endpoint: server.URL + "/mcp", HTTPClient: hc, DisableStandaloneSSE: true, MaxRetries: -1,
	}, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { session.Close() })
	return mcpProbe{t, session}
}

func (p mcpProbe) invoke(name string, args obj) (mcp.Content, string) {
	p.t.Helper()
	out, err := p.client.CallTool(p.t.Context(), &mcp.CallToolParams{Name: name, Arguments: args})
	if err != nil {
		return nil, err.Error()
	}
	if len(out.Content) != 1 {
		p.t.Fatalf("%s: expected single content", name)
	}
	if out.IsError {
		return nil, out.Content[0].(*mcp.TextContent).Text
	}
	return out.Content[0], ""
}
func (p mcpProbe) fails(name string, args obj, want string) {
	p.t.Helper()
	_, msg := p.invoke(name, args)
	if msg == "" || !strings.Contains(msg, want) {
		p.t.Fatalf("%s: expected failure containing %q, got %q", name, want, msg)
	}
}
func (p mcpProbe) read(name string, args obj) obj {
	p.t.Helper()
	out, msg := p.invoke(name, args)
	if msg != "" {
		p.t.Fatalf("%s failed: %s", name, msg)
	}
	var d obj
	if err := json.Unmarshal([]byte(out.(*mcp.TextContent).Text), &d); err != nil {
		p.t.Fatal(err)
	}
	return d
}
func (p mcpProbe) image(args obj) {
	p.t.Helper()
	out, msg := p.invoke("read_image", args)
	block, ok := out.(*mcp.ImageContent)
	if !ok || block.MIMEType != "image/png" {
		p.t.Fatal("expected PNG image block", msg)
	}
	img, err := png.Decode(bytes.NewReader(block.Data))
	if err != nil || img.Bounds().Dx() != 1 {
		p.t.Fatal("invalid image block", err)
	}
}

func TestMCPDesignBatch(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("设计负责人")
	path := user.project("检索")
	editor := newMCPProbe(t, user.token(path, "edit"))
	reader := newMCPProbe(t, user.token(path, "read"))
	commenter := newMCPProbe(t, user.token(path, "comment"))
	batch := obj{
		"baseVersion": 1, "summary": "检索详情与收藏闭环", "title": "文献检索", "document": "## 收藏\n已收藏文献展示在我的收藏中。",
		"aliases": obj{"search": "p1", "paper": "detail", "star": "favorite"},
		"operations": []obj{
			{"op": "update_page", "pageId": "$search", "set": obj{"name": "文献检索"}},
			{"op": "create_layer", "pageId": "$search", "layerId": "result", "set": obj{"type": "button", "x": 20, "y": 100, "w": 350, "h": 64, "text": "打开论文", "link": "$paper"}},
			{"op": "create_page", "pageId": "saved", "set": obj{"name": "我的收藏", "device": "app", "width": 390, "height": 844}},
			{"op": "create_page", "pageId": "$paper", "set": obj{"name": "详情", "device": "app", "width": 390, "height": 844, "elements": []obj{
				{"id": "$star", "type": "button", "text": "收藏", "x": 10, "y": 70, "w": 370, "h": 60, "bg": "#123456"},
				{"id": "back", "type": "button", "text": "返回", "x": 20, "y": 550, "w": 350, "h": 52, "link": "$search"},
			}}},
			{"op": "move_page", "pageId": "$paper", "index": 1},
			{"op": "set_link", "pageId": "detail", "layerId": "$star", "target": "saved"},
			{"op": "move_layer", "pageId": "detail", "layerId": "back", "toPageId": "saved", "x": 0, "index": 0},
			{"op": "update_layer", "pageId": "$paper", "layerId": "favorite", "set": obj{"bg": nil, "text": "收藏并查看"}},
		},
	}
	reader.fails("apply_design", batch, "")
	commenter.fails("apply_design", batch, "")
	preview := editor.read("apply_design", batch)
	if preview["dryRun"] != true || preview["version"] != float64(1) || preview["proposedVersion"] != float64(2) ||
		preview["inspection"].(obj)["issueCount"] != float64(0) || len(user.list(path+"/versions")) != 1 {
		t.Fatal("dry-run did not match clean proposal", preview)
	}
	batch["dryRun"] = false
	saved := editor.read("apply_design", batch)
	if saved["version"] != float64(2) || saved["dryRun"] != false || saved["status"] != "draft" || saved["titleChanged"] != true {
		t.Fatal("unexpected result", saved)
	}
	revisions := user.list(path + "/versions")
	if len(revisions) != 2 || revisions[0]["ai"] != true || revisions[0]["summary"] != batch["summary"] {
		t.Fatal("expected one attributable revision", revisions)
	}
	editor.fails("apply_design", batch, "409")
	d := reader.read("read_project", obj{})
	if d["title"] != batch["title"] || d["document"] != batch["document"] || d["design"].(obj)["pages"].([]any)[1].(obj)["id"] != "detail" {
		t.Fatal("lost one or more edits", d)
	}
	layer := reader.read("inspect_design", obj{"pageId": "detail", "layerId": "favorite"})["layer"].(obj)
	if layer["bg"] != nil || layer["link"] != "saved" || layer["text"] != "收藏并查看" {
		t.Fatal("partial patch failed", layer)
	}
	if latest := reader.read("inspect_design", obj{"pageId": "saved", "layerId": "back"}); latest["layer"].(obj)["x"] != float64(0) {
		t.Fatal("zero coordinate move ignored")
	}
	if old := reader.read("inspect_design", obj{"version": 1}); old["pageCount"] != float64(1) {
		t.Fatal("history changed")
	}
	reader.fails("inspect_design", obj{"layerId": "back"}, "pageId")
	reader.fails("inspect_design", obj{"pageId": "missing"}, "页面")
	change := obj{"op": "update_page", "pageId": "p1", "set": obj{"name": "不会生效"}}
	for _, invalid := range []obj{
		{"op": "create_page", "pageId": "saved", "set": obj{"name": "重复"}},
		{"op": "update_page", "pageId": "$missing", "set": obj{"name": "未知别名"}},
		{"op": "update_page", "pageId": "p1", "set": obj{"elements": []any{}}},
		{"op": "create_page", "pageId": "other", "set": obj{"elements": []any{nil}}},
		{"op": "move_page", "pageId": "detail", "index": 3},
		{"op": "move_layer", "pageId": "detail", "layerId": "favorite", "index": -1},
		{"op": "update_layer", "pageId": "detail", "layerId": "favorite", "set": obj{"id": "new"}},
		{"op": "update_layer", "pageId": "detail", "layerId": "favorite", "set": obj{"x": 1.5}},
		{"op": "set_link", "pageId": "detail", "layerId": "favorite", "target": "absent"},
		{"op": "delete_page", "pageId": "detail"},
		{"op": "delete_layer", "pageId": "saved", "layerId": "missing"},
	} {
		editor.fails("apply_design", obj{"baseVersion": 2, "summary": "非法修改", "dryRun": false, "operations": []obj{change, invalid}}, "")
	}
	if len(user.list(path+"/versions")) != 2 {
		t.Fatal("failed operation partially committed")
	}
	check := editor.read("apply_design", obj{"baseVersion": 2, "summary": "检查布局", "operations": []obj{
		{"op": "create_layer", "pageId": "p1", "layerId": "over", "set": obj{"type": "hotspot", "x": 30, "y": 140, "w": 380, "h": 30, "link": "detail"}},
		{"op": "set_link", "pageId": "detail", "layerId": "favorite", "target": ""},
	}})["inspection"].(obj)
	got := map[string]bool{}
	for _, issue := range check["issues"].([]any) {
		got[issue.(obj)["code"].(string)] = true
	}
	for _, code := range []string{"overlap", "out_of_bounds", "small_target", "dead_end", "unreachable"} {
		if !got[code] {
			t.Fatal("missing warning", code, check)
		}
	}
	editor.read("apply_design", obj{"baseVersion": 2, "summary": "取消收藏入口", "dryRun": false, "operations": []obj{
		{"op": "delete_page", "pageId": "saved"},
		{"op": "delete_layer", "pageId": "detail", "layerId": "favorite"},
	}})
	if res := reader.read("inspect_design", obj{}); res["pageCount"] != float64(2) || res["layerCount"] != float64(1) {
		t.Fatal("delete failed", res)
	}
}

func TestMCPImageBoundaries(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("图像负责人")
	path := user.project("文章插图")
	reader := newMCPProbe(t, user.token(path, "read"))
	editor := newMCPProbe(t, user.token(path, "edit"))
	other := newMCPProbe(t, user.token(user.project("独立项目"), "edit"))
	var pngData bytes.Buffer
	if err := png.Encode(&pngData, image.NewRGBA(image.Rect(0, 0, 1, 1))); err != nil {
		t.Fatal(err)
	}
	uri := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngData.Bytes())
	info := user.read("POST", path+"/assets", obj{"data": uri})
	args := obj{"assetId": info["id"]}
	reader.fails("read_image", args, "404")
	editor.fails("read_image", args, "404")
	extra := obj{"op": "create_layer", "pageId": "p1", "layerId": "icon", "set": obj{"type": "image", "x": 10, "y": 20, "w": 60, "h": 60, "src": "asset:" + info["id"].(string)}}
	batch := obj{"baseVersion": 1, "summary": "借用图片", "dryRun": false, "operations": []obj{extra}}
	editor.fails("apply_design", batch, "400")
	batch["dryRun"] = true
	editor.fails("apply_design", batch, "400")
	batch["dryRun"] = false
	doc := apiChange(1)
	doc["document"] = "![插图](" + info["src"].(string) + ")"
	user.expect("PUT", path, doc, 200)
	reader.image(args)
	other.fails("read_image", args, "404")
	other.fails("read_image", obj{"assetId": "../other"}, "ID")
	batch["baseVersion"] = 2
	batch["operations"] = []obj{extra, {"op": "create_layer", "pageId": "p1", "layerId": "inline", "set": obj{"type": "image", "x": 10, "y": 100, "w": 40, "h": 40, "src": uri}}}
	editor.read("apply_design", batch)
	reader.image(obj{"imageRef": "forma-image:p1:inline", "version": 3})
	reader.fails("read_image", obj{"imageRef": "forma-image:p1:inline", "version": 2}, "引用")
	layer := reader.read("inspect_design", obj{"pageId": "p1", "layerId": "icon"})["layer"].(obj)
	if layer["src"] != info["src"] {
		t.Fatal("asset shorthand lost", layer)
	}
}

func TestMCPDesignPendingEdits(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("协作负责人")
	path := owner.project("文档协同")
	editor := newMCPProbe(t, owner.token(path, "edit"))
	batch := obj{"baseVersion": 1, "summary": "改名", "dryRun": false, "operations": []obj{{"op": "update_page", "pageId": "p1", "set": obj{"name": "新名称"}}}}
	canvas := testDesign()
	canvas["pages"].([]obj)[0]["name"] = "未发布"
	owner.expect("POST", path+"/canvas", obj{"baseVersion": 1, "revision": 0, "design": canvas}, 200)
	editor.fails("apply_design", batch, "409")
	batch["dryRun"] = true
	editor.fails("apply_design", batch, "409")
	batch["dryRun"] = false
	owner.expect("POST", path+"/canvas", obj{"baseVersion": 1, "revision": 1, "design": testDesign()}, 200)
	owner.expect("POST", path+"/live", obj{"client": "designer1", "since": 0, "updates": []any{[]any{4, []any{0, "未发布"}}}}, 200)
	editor.fails("apply_design", batch, "409")
	d := editor.read("read_project", obj{})
	if d["document"] != "# 产品" || d["version"] != float64(1) {
		t.Fatal("private working state was exposed", d)
	}
}
