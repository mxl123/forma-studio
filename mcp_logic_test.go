package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMCPLogic(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("交互设计")
	path := user.project("状态机")
	id := strings.TrimPrefix(path, "/projects/")
	f.s.connectors = map[string][]connector{id: {{connectorInfo: connectorInfo{ID: "lookup-item", Name: "查询", Method: "GET", Params: []string{"quantity"}}, URL: "https://invalid.example/private", TokenEnv: "NEVER_EXPOSE", token: "test-secret"}}}
	editor := newMCPProbe(t, user.token(path, "edit"))
	reader := newMCPProbe(t, user.token(path, "read"))
	if _, ok := reader.read("design_schema", obj{})["connectors"]; ok {
		t.Fatal("catalog exposed to reader")
	}
	if _, ok := newMCPProbe(t, user.token(path, "comment")).read("design_schema", obj{})["connectors"]; ok {
		t.Fatal("catalog exposed to commenter")
	}
	catalog := editor.read("design_schema", obj{})["connectors"].([]any)
	raw, _ := json.Marshal(catalog)
	if len(catalog) != 1 || catalog[0].(obj)["id"] != "lookup-item" || strings.Contains(string(raw), "private") || strings.Contains(string(raw), "secret") || strings.Contains(string(raw), "NEVER_EXPOSE") {
		t.Fatal("incorrect connector catalog")
	}
	d, _, _, layer, _, req := logicFixture()
	delete(layer, "id")
	batch := obj{"baseVersion": 1, "summary": "状态机交互", "variables": d["variables"], "machines": d["machines"], "operations": []obj{
		{"op": "create_layer", "pageId": "p1", "layerId": "submit", "set": layer},
		{"op": "create_layer", "pageId": "p1", "layerId": "qty", "set": obj{"type": "input", "x": 20, "y": 30, "w": 150, "h": 50, "effect": obj{"bind": "amount"}}},
	}}
	preview := editor.read("apply_design", batch)["inspection"].(obj)
	if preview["issueCount"] != float64(0) || len(preview["apiIds"].([]any)) != 1 || preview["bindingCount"] != float64(2) || preview["variableTypes"].(obj)["amount"] != "number" || preview["machineStats"].(obj)["query"].(obj)["stateCount"] != float64(3) {
		t.Fatal("incomplete inspection", preview)
	}
	req["params"] = obj{}
	if editor.read("apply_design", batch)["inspection"].(obj)["issues"].([]any)[0].(obj)["code"] != "connector_params" {
		t.Fatal("expected parameter warning")
	}
	req["params"] = obj{"quantity": "amount"}
	req["api"] = "other"
	if editor.read("apply_design", batch)["inspection"].(obj)["issues"].([]any)[0].(obj)["code"] != "unknown_connector" {
		t.Fatal("expected missing connector warning")
	}
	req["api"] = "lookup-item"
	batch["dryRun"] = false
	if editor.read("apply_design", batch)["version"] != float64(2) {
		t.Fatal("preview leaked")
	}
	v := reader.read("read_project", obj{"pageId": "p1", "view": "design"})
	if len(v["machines"].([]any)) != 2 || len(v["variables"].([]any)) != 4 || v["page"].(obj)["elements"].([]any)[1].(obj)["effect"].(obj)["bind"] != "amount" {
		t.Fatal("missing definitions on page read")
	}
	if reader.read("inspect_design", obj{"pageId": "p1", "layerId": "submit"})["issueCount"] != float64(0) {
		t.Fatal("reader saw catalog warnings")
	}
	globals := obj{"baseVersion": 2, "summary": "修改全局定义", "operations": []obj{}, "dryRun": false}
	for _, key := range []string{"variables", "machines"} {
		for _, value := range []any{nil, []obj{}} {
			globals[key] = value
			editor.fails("apply_design", globals, "")
		}
		delete(globals, key)
	}
	machines := v["machines"].([]any)
	flow := machines[0].(obj)
	flow["states"] = append(flow["states"].([]any), "不可达")
	flow["rules"] = append(flow["rules"].([]any), obj{"from": "查询中", "event": "完成", "to": "不可达"})
	globals["machines"] = machines
	res := editor.read("apply_design", globals)
	issues := res["inspection"].(obj)["issues"].([]any)
	if len(issues) != 2 || issues[0].(obj)["code"] != "shadowed_rule" || issues[1].(obj)["code"] != "unreachable_state" {
		t.Fatal("expected static diagnostics", issues)
	}
	editor.read("apply_design", obj{"baseVersion": 3, "summary": "解除所有交互", "variables": []obj{}, "machines": []obj{}, "dryRun": false, "operations": []obj{
		{"op": "update_layer", "pageId": "p1", "layerId": "submit", "set": obj{"effect": nil}},
		{"op": "update_layer", "pageId": "p1", "layerId": "qty", "set": obj{"effect": nil}},
	}})
	current := reader.read("read_project", obj{})["design"].(obj)
	if len(current["variables"].([]any)) != 0 || len(current["machines"].([]any)) != 0 || current["pages"].([]any)[0].(obj)["elements"].([]any)[0].(obj)["effect"] != nil {
		t.Fatal("failed to clear interaction")
	}
	old := reader.read("read_version", obj{"version": 2})["design"].(obj)
	editor.read("update_project", obj{"baseVersion": 4, "summary": "恢复状态机", "design": old})
	old["machines"] = nil
	editor.fails("update_project", obj{"baseVersion": 5, "summary": "无效状态机", "design": old}, "400")
	user.expect("POST", path+"/canvas", obj{"baseVersion": 5, "revision": 0, "design": old}, 400)
}

func TestMCPLogicExample(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("查询原型")
	path := user.project("会议室查询")
	id := strings.TrimPrefix(path, "/projects/")
	f.s.connectors = map[string][]connector{id: {connectorFixture("slots", "GET", "https://invalid.example/slots", "day", "slot")}}
	editor := newMCPProbe(t, user.token(path, "edit"))
	schema := editor.read("design_schema", obj{})["reference"].(string)
	for _, block := range strings.Split(schema, "```json\n")[1:] {
		raw, _, _ := strings.Cut(block, "\n```")
		var example obj
		if err := json.Unmarshal([]byte(raw), &example); err != nil || example["machines"] == nil {
			continue
		}
		result := editor.read("apply_design", example)
		report := result["inspection"].(obj)
		if result["dryRun"] != true || report["issueCount"] != float64(0) || report["apiIds"].([]any)[0] != "slots" || len(user.list(path+"/versions")) != 1 {
			t.Fatal("invalid state machine example", report)
		}
		return
	}
	t.Fatal("design_schema lacks a valid state machine example")
}
