package main

import "testing"

func TestSaveReusesOnlyTheExactSyncedCanvas(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("画布引用")
	path := owner.project("同步保存")
	bot := owner.token(path, "edit")
	change := apiChange(1)
	change["useSyncedCanvas"] = true
	change["canvasRevision"] = 0
	// No ambiguous fallback between inline data and a server snapshot.
	owner.expect("PUT", path, change, 400)
	delete(change, "design")
	delete(change, "canvasRevision")
	owner.expect("PUT", path, change, 400)
	change["canvasRevision"] = 1
	owner.expect("PUT", path, change, 409)
	owner.read("POST", path+"/canvas", canvasDraft("同步页"))
	bot.expect("PUT", path, change, 403)
	updated := canvasDraft("最终页")
	updated["revision"] = 1
	owner.read("POST", path+"/canvas", updated)
	owner.expect("PUT", path, change, 409)
	change["canvasRevision"] = 2
	change["document"] = nil
	owner.expect("PUT", path, change, 400)
	change["document"] = "# 新需求"
	res := owner.read("PUT", path, change)
	if res["version"] != float64(2) || res["design"] != nil {
		t.Fatal("large payload echoed back", res)
	}
	get := func() obj { return owner.read("GET", path, nil) }
	title := func() any { return get()["design"].(obj)["pages"].([]any)[0].(obj)["name"] }
	if title() != "最终页" {
		t.Fatal("wrong draft")
	}
	owner.expect("PUT", path, change, 409)
	change["baseVersion"] = 2
	change["canvasRevision"] = 0
	owner.expect("PUT", path, change, 200)
	if title() != "最终页" {
		t.Fatal("wrong base for a document-only change")
	}
	// Legacy inline requests still get the full, validated design.
	if owner.read("PUT", path, apiChange(3))["design"] == nil {
		t.Fatal("missing design in default response")
	}
}

func TestSyncedCanvasStillPinsImages(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("图像保留")
	path := owner.project("图片审批")
	upload := owner.read("POST", path+"/assets", obj{"data": imageURI(t, "image/png", 42)})
	source := upload["src"].(string)
	owner.read("POST", path+"/canvas", obj{"baseVersion": 1, "revision": 0, "design": imageDesign(source)})
	change := apiChange(1)
	delete(change, "design")
	change["canvasRevision"], change["useSyncedCanvas"] = 1, true
	owner.read("PUT", path, change)
	link := owner.read("POST", path+"/shares", obj{"baseVersion": 2, "days": 1})
	requireImage(t, apiClient{apiFixture: f}, "/shared/"+link["token"].(string)+"/assets/"+upload["id"].(string), "image/png")
}
