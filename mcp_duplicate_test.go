package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"strings"
	"testing"
)

func TestMCPDuplicatePage(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("兴趣原型")
	path := owner.project("选择方向")
	editor := newMCPProbe(t, owner.token(path, "edit"))
	reader := newMCPProbe(t, owner.token(path, "read"))
	var data bytes.Buffer
	if err := png.Encode(&data, image.NewRGBA(image.Rect(0, 0, 1, 1))); err != nil {
		t.Fatal(err)
	}
	uri := "data:image/png;base64," + base64.StdEncoding.EncodeToString(data.Bytes())
	editor.read("apply_design", obj{"baseVersion": 1, "summary": "首屏", "dryRun": false, "operations": []obj{
		{"op": "create_layer", "pageId": "p1", "layerId": "photo", "set": obj{"type": "image", "x": 20, "y": 90, "w": 80, "h": 80, "src": uri}},
		{"op": "create_layer", "pageId": "p1", "layerId": "remove", "set": obj{"type": "button", "x": 20, "y": 200, "w": 80, "h": 48, "text": "取消", "link": "p1"}},
	}})
	req := obj{"baseVersion": 2, "summary": "不足三项与保存状态", "aliases": obj{"start": "p1", "two": "few"}, "operations": []obj{
		{"op": "create_layer", "pageId": "$start", "layerId": "back", "set": obj{"type": "button", "x": 20, "y": 300, "w": 80, "h": 48, "link": "ready"}},
		{"op": "duplicate_page", "sourcePageId": "$start", "pageId": "$two", "set": obj{"name": "不足三项"}, "index": 0},
		{"op": "update_layer", "pageId": "$two", "layerId": "remove", "set": obj{"text": "还需 1 项"}},
		{"op": "duplicate_page", "sourcePageId": "few", "pageId": "ready"},
		{"op": "delete_layer", "pageId": "ready", "layerId": "remove"},
		{"op": "set_link", "pageId": "$start", "layerId": "remove", "target": "few"},
	}}
	reader.fails("apply_design", req, "")
	preview := editor.read("apply_design", req)
	if preview["inspection"].(obj)["pageCount"] != float64(3) || len(owner.list(path+"/versions")) != 2 {
		t.Fatal("preview mutated history or lost the duplicate")
	}
	req["dryRun"] = false
	editor.read("apply_design", req)
	pages := reader.read("read_project", obj{})["design"].(obj)["pages"].([]any)
	few, start, ready := pages[0].(obj), pages[1].(obj), pages[2].(obj)
	if few["id"] != "few" || start["id"] != "p1" || ready["id"] != "ready" || few["name"] != "不足三项" || ready["name"] != few["name"] || start["name"] != "主页" {
		t.Fatal("page order, alias or name mismatch", pages)
	}
	copyLayers, original := few["elements"].([]any), start["elements"].([]any)
	if len(copyLayers) != 3 || len(ready["elements"].([]any)) != 2 || copyLayers[1].(obj)["text"] != "还需 1 项" || original[1].(obj)["text"] != "取消" {
		t.Fatal("layers must be independently editable", pages)
	}
	if copyLayers[1].(obj)["link"] != "few" || copyLayers[2].(obj)["link"] != "ready" || copyLayers[0].(obj)["src"] != "forma-image:few:photo" {
		t.Fatal("self-link, external link or image reference mismatch", copyLayers)
	}
	reader.image(obj{"imageRef": "forma-image:few:photo", "version": 3})
	reader.image(obj{"imageRef": "forma-image:p1:photo", "version": 2})
	editor.fails("apply_design", req, "409")
	first := obj{"op": "update_page", "pageId": "p1", "set": obj{"name": "应当回滚"}}
	for _, op := range []obj{
		{"op": "duplicate_page", "sourcePageId": "p1", "pageId": "few"},
		{"op": "duplicate_page", "sourcePageId": "absent", "pageId": "new"},
		{"op": "duplicate_page", "pageId": "new"},
		{"op": "duplicate_page", "sourcePageId": "$unknown", "pageId": "new"},
		{"op": "duplicate_page", "sourcePageId": "p1", "pageId": "new", "index": 8},
		{"op": "duplicate_page", "sourcePageId": "p1", "pageId": "new", "set": obj{"name": " "}},
		{"op": "duplicate_page", "sourcePageId": "p1", "pageId": "new", "set": obj{"name": "副本", "width": 400}},
		{"op": "duplicate_page", "sourcePageId": "p1", "pageId": "new", "layerId": "photo"},
		{"op": "update_page", "sourcePageId": "p1", "pageId": "few", "set": obj{"name": "误用"}},
	} {
		editor.fails("apply_design", obj{"baseVersion": 3, "summary": "检查复制", "dryRun": false, "operations": []obj{first, op}}, "")
	}
	if len(owner.list(path+"/versions")) != 3 {
		t.Fatal("an invalid batch wrote a version")
	}
}

func TestDuplicatePageBudget(t *testing.T) {
	source := obj{"id": "home", "elements": []any{obj{"id": "body", "text": strings.Repeat("z", 3000)}}}
	ed := designEditor{pages: []any{source}, copiedBytes: (6 << 20) - 5000}
	copyPage := designOperation{Op: "duplicate_page", SourcePageID: "home", PageID: "copy"}
	if _, err := ed.apply(copyPage); err != nil {
		t.Fatal(err)
	}
	if _, err := ed.apply(designOperation{Op: "delete_page", PageID: "copy"}); err != nil {
		t.Fatal(err)
	}
	if _, err := ed.apply(copyPage); err == nil || !strings.Contains(err.Error(), "6 MiB") || len(ed.pages) != 1 {
		t.Fatal("cumulative copy limit was bypassed", err)
	}
}
