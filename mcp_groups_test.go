package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMCPSelectionExample(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("原型示例")
	path := user.project("兴趣方向")
	editor := newMCPProbe(t, user.token(path, "edit"))
	schema := editor.read("design_schema", obj{})["reference"].(string)
	for _, block := range strings.Split(schema, "```json\n")[1:] {
		raw, _, _ := strings.Cut(block, "\n```")
		var example obj
		if err := json.Unmarshal([]byte(raw), &example); err != nil || example["groups"] == nil {
			continue
		}
		result := editor.read("apply_design", example)
		report := result["inspection"].(obj)
		stats := report["groupStats"].(obj)["interest"].(obj)
		if result["dryRun"] != true || report["issueCount"] != float64(0) || stats["initialCount"] != float64(3) || stats["optionCount"] != float64(4) {
			t.Fatal("unexpected design_schema example result", result)
		}
		return
	}
	t.Fatal("design_schema is missing a valid groups example")
}

func TestMCPSelectionBindings(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("设计负责人")
	path := user.project("标签选择")
	editor := newMCPProbe(t, user.token(path, "edit"))
	reader := newMCPProbe(t, user.token(path, "read"))

	option := selectionLayer("coffee", "option")
	option["behavior"] = obj{"kind": "option", "group": "$g", "initial": true}
	option["type"], option["h"] = "hotspot", 36
	limit := selectionLayer("limit", "hint")
	submit := selectionLayer("save", "submit")
	submit["link"] = "summary"
	mirror := selectionLayer("mirror", "option")
	mirror["behavior"] = obj{"kind": "option", "group": "topic", "value": "$v", "initial": false}
	mirror["link"] = "p1"
	group := obj{"id": "$g", "name": "兴趣", "min": 2, "max": 2}
	batch := obj{
		"baseVersion": 1, "summary": "兴趣规则和摘要", "aliases": obj{"g": "topic", "v": "coffee"},
		"groups": []obj{group, {"id": "other", "name": "其他选项", "min": 0, "max": 1}},
		"operations": []obj{
			{"op": "create_page", "pageId": "summary", "set": obj{"device": "app", "width": 390, "height": 844, "name": "摘要", "elements": []obj{mirror}}},
		},
	}
	for _, layer := range []obj{option, limit, submit} {
		id := layer["id"]
		delete(layer, "id")
		batch["operations"] = append(batch["operations"].([]obj), obj{"op": "create_layer", "pageId": "p1", "layerId": id, "set": layer})
	}
	preview := editor.read("apply_design", batch)["inspection"].(obj)
	if preview["bindingCount"] != float64(4) || preview["bindingsTruncated"] != false || len(preview["bindings"].([]any)) != 4 {
		t.Fatal("unexpected bindings", preview)
	}
	stats := preview["groupStats"].(obj)["topic"].(obj)
	if stats["optionCount"] != float64(1) || stats["initialCount"] != float64(1) {
		t.Fatal("cross-page option was not deduplicated", stats)
	}
	want := map[string]string{"empty_group": "other", "insufficient_options": "topic", "small_target": "coffee", "overlap": "save"}
	for _, item := range preview["issues"].([]any) {
		issue := item.(obj)
		code := str(issue["code"])
		id, ok := want[code]
		if !ok || issue["groupId"] != id && issue["layerId"] != id {
			t.Fatal("unexpected problem", issue)
		}
		delete(want, code)
	}
	if len(want) != 0 || len(user.list(path+"/versions")) != 1 {
		t.Fatal("missing warning or published preview", want)
	}
	batch["dryRun"] = false
	editor.fails("apply_design", obj{"baseVersion": 1, "summary": "非法空值", "groups": nil, "operations": []obj{{"op": "update_page", "pageId": "p1", "set": obj{"name": "测试"}}}}, "")
	editor.read("apply_design", batch)
	focus := reader.read("inspect_design", obj{"pageId": "summary", "layerId": "mirror"})
	binding := focus["bindings"].([]any)[0].(obj)
	if focus["issueCount"] != float64(1) || focus["bindingCount"] != float64(1) || binding["link"] != "p1" ||
		binding["behavior"].(obj)["value"] != "coffee" || focus["layer"].(obj)["behavior"].(obj)["initial"] != false {
		t.Fatal("unexpected focused inspection", focus)
	}
	pageView := reader.read("read_project", obj{"pageId": "p1", "view": "design"})
	if len(pageView["groups"].([]any)) != 2 || pageView["page"].(obj)["elements"].([]any)[0].(obj)["behavior"].(obj)["group"] != "topic" {
		t.Fatal("page read lost group definition or binding", pageView)
	}
	page := pageView["page"].(obj)
	page["name"] = "兴趣方向"
	editor.read("update_project", obj{"baseVersion": 2, "summary": "页面改名", "page": page})
	change := obj{"baseVersion": 3, "summary": "调整约束", "dryRun": false, "operations": []obj{}, "groups": []obj{}}
	editor.fails("apply_design", change, "topic") // orphaned references
	change["groups"] = nil
	editor.fails("apply_design", change, "")
	change["groups"] = []obj{{"id": "topic", "name": "兴趣", "min": 1, "max": 1, "requireChange": true}}
	res := editor.read("apply_design", change)
	if res["version"] != float64(4) || res["inspection"].(obj)["issues"].([]any)[0].(obj)["code"] != "unchangeable_group" {
		t.Fatal("unexpected group-only result", res)
	}
	update := obj{"op": "update_layer", "pageId": "p1", "layerId": "save", "set": obj{"behavior": nil}}
	change = obj{"baseVersion": 4, "summary": "保留跳转", "dryRun": false, "operations": []obj{update}}
	editor.read("apply_design", change)
	layer := reader.read("inspect_design", obj{"pageId": "p1", "layerId": "save"})["layer"].(obj)
	if _, present := layer["behavior"]; present || layer["link"] != "summary" {
		t.Fatal("behavior removal damaged link", layer)
	}
	saved := reader.read("read_version", obj{"version": 2, "view": "design"})["design"].(obj)
	if len(saved["groups"].([]any)) != 2 {
		t.Fatal("historic group definition was mutated", saved)
	}
	args := obj{"baseVersion": 5, "summary": "恢复选择组", "design": saved}
	g := saved["groups"].([]any)[0].(obj)
	g["script"] = "alert()"
	editor.fails("update_project", args, "400")
	delete(g, "script")
	editor.read("update_project", args)
	if reader.read("inspect_design", obj{})["bindingCount"] != float64(4) {
		t.Fatal("full replacement lost bindings")
	}
}

func TestMCPSelectionVisibility(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("显示条件")
	editor := newMCPProbe(t, user.token(user.project("按选择显示"), "edit"))
	a, b := selectionLayer("save", "submit"), selectionLayer("reset", "reset")
	a["visibleWhen"] = obj{"group": "$g", "condition": "selected", "value": "$coffee"}
	b["visibleWhen"] = obj{"group": "topic", "condition": "unselected", "value": "coffee"}
	b["link"] = "p1"
	notice := obj{"id": "notice", "type": "text", "x": 10, "y": 10, "w": 80, "h": 30,
		"visibleWhen": obj{"group": "topic", "condition": "selected", "value": "missing"}}
	req := obj{"baseVersion": 1, "summary": "按选择显示", "dryRun": false,
		"groups": []obj{{"id": "topic", "name": "兴趣", "min": 0, "max": 1}}, "aliases": obj{"g": "topic", "coffee": "coffee"},
		"operations": []obj{
			{"op": "create_page", "pageId": "actions", "set": obj{"name": "操作", "device": "app", "width": 390, "height": 844, "elements": []obj{a, b, notice}}},
			{"op": "create_layer", "pageId": "p1", "layerId": "coffee", "set": obj{"type": "button", "x": 10, "y": 80, "w": 80, "h": 50, "behavior": obj{"group": "topic", "kind": "option"}, "link": "actions"}},
		}}
	report := editor.read("apply_design", req)["inspection"].(obj)
	if report["issueCount"] != float64(1) || report["bindingCount"] != float64(4) {
		t.Fatal("opposite visibility rules or cross-page option incorrectly flagged", report)
	}
	issue := report["issues"].([]any)[0].(obj)
	if issue["code"] != "missing_visibility_option" || issue["groupId"] != "topic" || issue["layerId"] != "notice" {
		t.Fatal("missing dangling option warning", issue)
	}
	focus := obj{"pageId": "actions", "layerId": "save"}
	check := editor.read("inspect_design", focus)
	rule := check["bindings"].([]any)[0].(obj)["visibleWhen"].(obj)
	if rule["group"] != "topic" || rule["value"] != "coffee" || check["issueCount"] != float64(0) {
		t.Fatal("aliases or focused visibility check failed", check)
	}
	editor.read("apply_design", obj{"baseVersion": 2, "summary": "移除条件", "dryRun": false,
		"operations": []obj{{"op": "update_layer", "pageId": "actions", "layerId": "save", "set": obj{"visibleWhen": nil}}}})
	check = editor.read("inspect_design", focus)
	layer := check["layer"].(obj)
	if layer["visibleWhen"] != nil || layer["behavior"].(obj)["kind"] != "submit" || check["issues"].([]any)[0].(obj)["code"] != "overlap" {
		t.Fatal("clearing visibility changed the action or failed to surface an overlap", check)
	}
}
