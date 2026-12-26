package main

import (
	"encoding/json"
	"testing"
)

func TestCanvasLayerPatchChecksAuthorVersionAndImages(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, reader := f.register("画板负责人"), f.register("画板只读")
	layer := func(x int) obj {
		return obj{"id": "a", "type": "text", "x": x, "y": 0, "w": 48, "h": 30, "text": "<审批> & 进度"}
	}
	design := testDesign()
	pages := design["pages"].([]obj)
	pages[0]["elements"] = []obj{layer(2), {"id": "b", "type": "text", "x": 0, "y": 1, "w": 40, "h": 15}}
	p2 := testDesign()["pages"].([]obj)[0]
	p2["id"] = "other"
	p2["elements"] = []obj{layer(3)}
	design["pages"] = append(pages, p2)
	design["groups"] = []obj{}
	path := "/projects/" + owner.read("POST", "/projects", obj{"title": "局部同步", "kind": "app", "document": "# 目标", "design": design})["id"].(string)
	owner.read("POST", path+"/members", obj{"name": "画板只读", "role": "viewer"})
	endpoint := path + "/canvas"
	patch := func(rev int, layers ...obj) obj {
		return obj{"baseVersion": 1, "revision": rev, "layerPatch": obj{"page": 0, "pageId": "p1", "layers": layers}}
	}
	reader.expect("POST", endpoint, patch(0, layer(4)), 403)
	owner.token(path, "edit").expect("POST", endpoint, patch(0, layer(4)), 403)
	both := patch(0, layer(4))
	both["design"] = design
	owner.expect("POST", endpoint, both, 400)
	for _, x := range []obj{patch(0), patch(0, layer(-2)), patch(0, layer(1), layer(2)), patch(0, obj{"id": "missing"}), patch(0, obj{"id": "a", "unexpected": true}), patch(0, obj{"id": "a", "type": "image", "x": 0, "y": 0, "w": 20, "h": 20, "src": "/api/projects/unrelated/assets/other"})} {
		owner.expect("POST", endpoint, x, 400)
	}
	for _, v := range []obj{{"page": 1}, {"page": -1}, {"page": nil}, {"pageId": "other"}, {"page": 50}} {
		req := patch(0, layer(1))
		for key, value := range v {
			req["layerPatch"].(obj)[key] = value
		}
		owner.expect("POST", endpoint, req, 400)
	}
	if res := owner.read("POST", endpoint, patch(0, layer(7))); res["revision"] != float64(1) || res["design"] != nil {
		t.Fatal("wrong first response")
	}
	owner.expect("POST", endpoint, patch(0, layer(8)), 409)
	check := func(x int, y int, dirty bool) {
		t.Helper()
		res := owner.read("GET", endpoint, nil)
		current := res["design"].(obj)
		pages := current["pages"].([]any)
		items := pages[0].(obj)["elements"].([]any)
		a := items[0].(obj)
		if a["x"] != float64(x) || a["text"] != "<审批> & 进度" || items[1].(obj)["y"] != float64(y) || pages[1].(obj)["elements"].([]any)[0].(obj)["x"] != float64(3) || current["groups"] == nil || res["dirty"] != dirty {
			t.Error("wrong patch result", res)
		}
	}
	check(7, 1, true)
	b := obj{"id": "b", "type": "text", "x": 0, "y": 4, "w": 40, "h": 15}
	owner.read("POST", endpoint, patch(1, b))
	check(7, 4, true)
	b["y"] = 1
	owner.read("POST", endpoint, patch(2, layer(2), b))
	check(2, 1, false)
	owner.read("POST", endpoint, patch(3, layer(9)))
	save := apiChange(1)
	delete(save, "design")
	save["canvasRevision"], save["useSyncedCanvas"] = 4, true
	owner.expect("PUT", path, save, 200)
	owner.expect("POST", endpoint, patch(0, layer(10)), 409)
	persisted := owner.read("GET", path, nil)["design"].(obj)
	if persisted["pages"].([]any)[0].(obj)["elements"].([]any)[0].(obj)["x"] != float64(9) {
		t.Fatal("patch not persisted")
	}
}

func TestCanvasLayerPatchKeepsOtherSections(t *testing.T) {
	raw := []byte(`{"pages":[{"id":"p1","device":"app","width":390,"height":844,"name":"主页","elements":[{"id":"a","text":"old"}]}],"guide":{"kind":"ui","sourceVersion":1},"machines":[{"id":"m"}],"groups":[],"variables":[{"name":"<a>"}]}`)
	next := json.RawMessage(`{"id":"a","text":"new"}`)
	zero := 0
	p := canvasLayerPatch{Page: &zero, PageID: "p1", Layers: []json.RawMessage{next}}
	got, _, err := p.apply(raw)
	want := []byte(`{"pages":[{"id":"p1","device":"app","width":390,"height":844,"name":"主页","elements":[{"id":"a","text":"new"}]}],"guide":{"kind":"ui","sourceVersion":1},"machines":[{"id":"m"}],"groups":[],"variables":[{"name":"<a>"}]}`)
	if err != nil || !sameCanvas(got, want) {
		t.Fatal("lost design metadata", err, string(got))
	}
	if _, _, err = p.apply([]byte(`{"pages":[],"future":[] }`)); err == nil {
		t.Fatal("unknown fields silently dropped")
	}
}

func TestCanvasLayerPatchConcurrentWriters(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor := f.register("画板甲"), f.register("画板乙")
	design := testDesign()
	layer := func(x int) obj { return obj{"type": "rect", "id": "a", "x": x, "y": 10, "w": 60, "h": 20} }
	design["pages"].([]obj)[0]["elements"] = []obj{layer(5)}
	path := "/projects/" + owner.read("POST", "/projects", obj{"title": "同时编辑", "kind": "app", "document": "# 目标", "design": design})["id"].(string)
	owner.read("POST", path+"/members", obj{"name": "画板乙", "role": "editor"})
	endpoint := path + "/canvas"
	results := make(chan int, 2)
	for i, c := range []apiClient{owner, editor} {
		go func() {
			results <- c.send("POST", endpoint, obj{"baseVersion": 1, "revision": 0, "layerPatch": obj{"page": 0, "pageId": "p1", "layers": []obj{layer(7 + i)}}}).Code
		}()
	}
	a, b := <-results, <-results
	if !(a == 200 && b == 409 || b == 200 && a == 409) {
		t.Fatal("both writers must not win", a, b)
	}
	if latest := owner.read("GET", endpoint, nil); latest["revision"] != float64(1) {
		t.Fatal("unexpected revision")
	}
}
