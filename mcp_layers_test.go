package main

import (
	"encoding/json"
	"maps"
	"slices"
	"strings"
	"testing"
)

func TestLayerMetadataContract(t *testing.T) {
	check := func(fields obj, valid bool) {
		t.Helper()
		layer := selectionLayer("key", "option")
		maps.Copy(layer, fields)
		raw, err := json.Marshal(selectionDesign(layer))
		if err != nil {
			t.Fatal(err)
		}
		if err = validateDesign(raw); (err == nil) != valid {
			t.Errorf("metadata %v valid=%v, got %v", fields, valid, err)
		}
	}
	check(obj{"name": strings.Repeat("图", 80), "locked": true, "hidden": false, "groupId": strings.Repeat("g", 64)}, true)
	check(obj{"groupId": "topic"}, true) // Independent from behavior.group.
	for _, patch := range []obj{
		{"name": ""}, {"name": " \n "}, {"name": strings.Repeat("图", 81)}, {"name": 123},
		{"hidden": nil}, {"hidden": 1}, {"locked": "false"}, {"Locked": true},
		{"groupId": ""}, {"groupId": "invalid!"}, {"groupId": strings.Repeat("g", 65)}, {"groupId": true},
	} {
		check(patch, false)
	}
}

func TestMCPLayerOrganization(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("版式设计")
	path := user.project("图层组合")
	editor := newMCPProbe(t, user.token(path, "edit"))
	reader := newMCPProbe(t, user.token(path, "read"))
	for _, field := range []string{"groupId", "locked", "hidden", "layerGroups"} {
		if !strings.Contains(str(reader.read("design_schema", obj{})["reference"]), field) {
			t.Fatal("design contract missing", field)
		}
	}
	batch := obj{
		"baseVersion": 1, "summary": "调整课程卡片", "aliases": obj{"card": "course_card"},
		"operations": []obj{
			{"op": "create_layer", "pageId": "p1", "layerId": "old", "set": obj{"type": "button", "x": 20, "y": 20, "w": 40, "h": 40, "link": "detail", "hidden": true, "locked": true, "groupId": "$card", "name": "旧入口", "text": "更多"}},
			{"op": "create_layer", "pageId": "p1", "layerId": "primary", "set": obj{"type": "button", "x": 20, "y": 20, "w": 100, "h": 48, "locked": true, "link": "detail"}},
			{"op": "update_layer", "pageId": "p1", "layerId": "primary", "set": obj{"name": "主入口", "groupId": "$card"}},
			{"op": "move_layer", "pageId": "p1", "layerId": "primary", "index": 0},
			{"op": "create_page", "pageId": "detail", "set": obj{"name": "课程详情", "device": "app", "width": 390, "height": 844, "elements": []obj{
				{"id": "back", "type": "button", "x": 20, "y": 100, "w": 90, "h": 48, "groupId": "$card", "link": "p1"},
			}}},
		},
	}
	preview := editor.read("apply_design", batch)["inspection"].(obj)
	if preview["issueCount"] != float64(0) || !preview["pages"].([]any)[1].(obj)["reachable"].(bool) ||
		preview["pages"].([]any)[0].(obj)["hiddenLayerCount"] != float64(1) ||
		preview["pages"].([]any)[0].(obj)["lockedLayerCount"] != float64(2) {
		t.Fatal("hidden layer participated in hit testing or lock disabled navigation", preview)
	}
	if len(user.list(path+"/versions")) != 1 {
		t.Fatal("preview persisted")
	}
	batch["dryRun"] = false
	editor.read("apply_design", batch)
	focus := reader.read("inspect_design", obj{"pageId": "p1", "layerId": "old"})
	layer := focus["layer"].(obj)
	if focus["index"] != float64(1) || layer["hidden"] != true || layer["locked"] != true || layer["name"] != "旧入口" ||
		layer["groupId"] != "course_card" || !slices.Equal(focus["layerGroups"].(obj)["course_card"].([]any), []any{"primary", "old"}) {
		t.Fatal("incorrect layer fields or grouping order", focus)
	}
	update := obj{"op": "update_layer", "pageId": "p1", "layerId": "primary", "set": obj{"hidden": true}}
	step := obj{"baseVersion": 2, "summary": "临时隐藏全部图层", "operations": []obj{update}}
	report := editor.read("apply_design", step)["inspection"].(obj)
	if len(report["pages"].([]any)[0].(obj)["targets"].([]any)) != 0 || report["pages"].([]any)[1].(obj)["reachable"] != false {
		t.Fatal("hidden navigation still active", report)
	}
	issues := map[string]bool{}
	for _, v := range report["issues"].([]any) {
		issues[str(v.(obj)["code"])] = true
	}
	if !issues["empty_page"] || !issues["dead_end"] || !issues["unreachable"] {
		t.Fatal("missing hidden-page diagnostics", report)
	}
	update["set"] = obj{"groupId": "$missing"}
	editor.fails("apply_design", step, "groupId")
	step["summary"] = "解除组合并将主入口移至另一页"
	step["dryRun"] = false
	step["operations"] = []obj{
		{"op": "update_layer", "pageId": "p1", "layerId": "old", "set": obj{"name": nil, "locked": nil, "hidden": nil, "groupId": nil}},
		{"op": "move_layer", "pageId": "p1", "layerId": "primary", "toPageId": "detail", "y": 160},
	}
	editor.read("apply_design", step)
	view := reader.read("inspect_design", obj{"pageId": "p1", "layerId": "old"})
	for _, key := range []string{"name", "locked", "hidden", "groupId"} {
		if _, ok := view["layer"].(obj)[key]; ok {
			t.Fatal("property not cleared", key)
		}
	}
	if view["layer"].(obj)["text"] != "更多" || view["layer"].(obj)["link"] != "detail" {
		t.Fatal("lost text or link", view)
	}
	dest := reader.read("inspect_design", obj{"pageId": "detail", "layerId": "primary"})
	if dest["layer"].(obj)["groupId"] != nil || dest["layer"].(obj)["locked"] != true || dest["layer"].(obj)["name"] != "主入口" ||
		!slices.Equal(dest["layerGroups"].(obj)["course_card"].([]any), []any{"back"}) {
		t.Fatal("cross-page move joined unrelated group", dest)
	}
	previous := reader.read("read_version", obj{"version": 2, "pageId": "p1", "view": "design"})
	if previous["page"].(obj)["elements"].([]any)[1].(obj)["hidden"] != true {
		t.Fatal("historic layer changed")
	}
}

func TestLayerGroupSurvivesCollaborativeSave(t *testing.T) {
	// Exercise the actual examples served to clients by design_schema.
	example := func(heading string) obj {
		t.Helper()
		_, section, ok := strings.Cut(designReference, "## "+heading+"\n")
		section, _, _ = strings.Cut(section, "\n## ")
		_, snippet, found := strings.Cut(section, "```json\n")
		raw, _, closed := strings.Cut(snippet, "\n```")
		if !ok || !found || !closed {
			t.Fatalf("missing JSON example in %q", heading)
		}
		var out obj
		if err := json.Unmarshal([]byte(raw), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	f := newAPIFixture(t, false)
	owner, designer := f.register("项目拥有者"), f.register("协作设计者")
	project := owner.read("POST", "/projects", obj{"title": "封面组合", "kind": "app", "document": "# 需求", "design": example("最小可交互原型")})
	path := "/projects/" + project["id"].(string)
	owner.expect("POST", path+"/members", obj{"name": "协作设计者", "role": "editor"}, 200)
	bot := newMCPProbe(t, owner.token(path, "edit"))
	batch := example("组织图层")
	preview := bot.read("apply_design", batch)
	if preview["dryRun"] != true || preview["inspection"].(obj)["issueCount"] != float64(0) {
		t.Fatal("schema example invalid", preview)
	}
	batch["dryRun"] = false
	bot.read("apply_design", batch)
	data := designer.read("GET", path, nil)["design"].(obj)
	layer := data["pages"].([]any)[0].(obj)["elements"].([]any)[2].(obj)
	if layer["name"] != "封面标题" || layer["groupId"] != "hero_block" {
		t.Fatal(layer)
	}
	layer["hidden"] = true
	layer["locked"] = true
	canvas := path + "/canvas"
	designer.expect("POST", canvas, obj{"baseVersion": 2, "revision": 0, "design": data}, 200)
	focus := obj{"pageId": "home", "layerId": "title"}
	if r := bot.read("inspect_design", focus); r["layer"].(obj)["hidden"] != nil {
		t.Fatal("draft exposed", r)
	}
	draft := owner.read("GET", canvas, nil)
	change := apiChange(2)
	change["canvasRevision"] = draft["revision"]
	change["design"] = draft["design"]
	owner.expect("PUT", path, change, 200)
	final := bot.read("inspect_design", focus)["layer"].(obj)
	if final["groupId"] != "hero_block" || final["hidden"] != true || final["locked"] != true || final["name"] != "封面标题" {
		t.Fatal(final)
	}
}
