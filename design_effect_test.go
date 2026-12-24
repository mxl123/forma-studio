package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"strings"
	"testing"
)

func TestPrototypeExpressions(t *testing.T) {
	symbols := map[string]scalarType{"flag": booleanType, "n": numberType, "name": stringType, "form": stringType}
	for expr, typ := range map[string]scalarType{
		"0": numberType, "-.1": numberType, "+12.": numberType, "!false || flag && n >= 3": booleanType,
		"form == '待确认' && name !== \"\"":                    booleanType,
		"flag ? trim(name) : n < 3 ? 'a' : 'b'":             stringType,
		"round(min(n, 1., .5) * max(0, -n) + n / 2 % 3, 2)": numberType,
		"true && false ? 1 : n + 2":                         numberType, "'总计 ' + n + flag": stringType,
		"'\\n\\t\\r\\\\\\\"\\''": stringType, "len('😺')===1": booleanType,
		"false && (1 / 0 > 0)":                   booleanType,
		strings.Repeat("!", 32) + "flag":         booleanType,
		"'" + strings.Repeat("文", 498) + "'":     stringType,
		"min(" + strings.Repeat("1,", 15) + "n)": numberType,
		strings.Repeat("n+", 99) + "-n":          numberType,
	} {
		if err := checkExpression(expr, typ, symbols); err != nil {
			t.Errorf("valid %.50s: %v", expr, err)
		}
	}
	for _, expr := range []string{"", " ", "'", "\"incomplete", "'\\q'", "'raw\ttab'", "()", "(", "1.2.3", "2e3", "n ? 0 : 1", "true ? 1 : false", "true ? 1", "1 2", "n > 2 && 4", "1 > 0 == 0",
		"flag + 2", "n == '1'", "'a' < 'b'", "n +", "n = 3", "n[0]", "name.length", "window.alert(1)", "alert('x')", "new Function()", "true || missing", "true ? 'ok' : absent",
		"min()", "min(1,)", "round(name)", "len(1)", "trim(1)", "len('1', '2')", "true && 1", "n && flag", "n | 3", "n++;", "name + this", "9007199254740992", "(1", "1)", "1 / / 2", "1/*x*/+1",
		strings.Repeat("!", 33) + "flag", "'" + strings.Repeat("文", 499) + "'", "max(" + strings.Repeat("1,", 16) + "1)", strings.Repeat("n+", 100) + "n",
	} {
		if err := checkExpression(expr, "", symbols); err == nil {
			t.Errorf("accepted invalid expression %.50s", expr)
		}
	}
}

func logicFixture() (d, machine, rule, layer, effect, request obj) {
	d = testDesign()
	d["variables"] = []obj{
		{"id": "amount", "name": "数量", "initial": 0}, {"id": "label", "name": "结果", "initial": ""},
		{"id": "error", "name": "错误", "initial": ""}, {"id": "ready", "name": "可用", "initial": true},
	}
	rule = obj{"from": "待查", "event": "提交", "to": "查询中", "guard": "ready && amount > 0 && other == '开'", "set": obj{"ready": "false"}}
	machine = obj{"id": "query", "name": "提交", "states": []string{"待查", "查询中", "已完成"}, "initial": "待查", "rules": []obj{
		rule, {"from": "查询中", "event": "完成", "to": "已完成"}, {"from": "查询中", "event": "失败", "to": "待查", "set": obj{"ready": "true"}},
	}}
	d["machines"] = []obj{machine, {"id": "other", "name": "独立", "states": []string{"开"}, "initial": "开", "rules": []obj{}}}
	request = obj{"api": "lookup-item", "params": obj{"quantity": "amount"}, "map": obj{"label": "items.0.title"}, "error": "error", "success": "完成", "failure": "失败"}
	effect = obj{"machine": "query", "event": "提交", "enable": "amount>0", "show": "query != '已完成'", "text": "'查询 ' + amount", "request": request, "transition": obj{"kind": "scale", "duration": 240}}
	layer = obj{"id": "lookup", "type": "button", "x": 20, "y": 100, "w": 160, "h": 50, "effect": effect}
	d["pages"].([]obj)[0]["elements"] = []obj{layer}
	return
}

func checkLogicDesign(t *testing.T, d obj, valid bool) {
	t.Helper()
	b, err := json.Marshal(d)
	if err != nil {
		t.Fatal(err)
	}
	if err = validateDesign(b); (err == nil) != valid {
		t.Fatalf("expected valid=%v got %v in %.800s", valid, err, b)
	}
}

func TestPrototypeLogicValidation(t *testing.T) {
	d, _, _, layer, _, _ := logicFixture()
	checkLogicDesign(t, d, true)
	for _, typ := range []string{"fade", "left", "right", "up", "down", "scale"} {
		for _, duration := range []int{80, 1200} {
			layer["effect"] = obj{"transition": obj{"kind": typ, "duration": duration}}
			checkLogicDesign(t, d, true)
		}
	}
	layer["type"] = "input"
	for _, binding := range []string{"label", "amount"} {
		layer["effect"] = obj{"bind": binding, "enable": "ready"}
		checkLogicDesign(t, d, true)
	}
	for _, patch := range []obj{{"bind": "ready"}, {"bind": "query"}, {"bind": "amount", "request": obj{"api": "ok"}}, {"bind": "amount", "set": obj{}}, {"bind": "label", "machine": "query", "event": "提交"}} {
		layer["effect"] = patch
		checkLogicDesign(t, d, false)
	}
	for section, patches := range map[string][]obj{
		"root": {
			{"variables": nil}, {"machines": nil}, {"variables": make([]obj, 129)},
			{"machines": make([]obj, 33)}, {"variables": []obj{{"name": "n", "id": "v1"}}},
		},
		"variable": {
			{"id": "true"}, {"id": "constructor"}, {"id": "__proto__"}, {"id": "bad-id"},
			{"id": strings.Repeat("x", 41)}, {"id": "query"}, {"id": "ready"}, {"name": " "},
			{"initial": nil}, {"initial": []int{0}}, {"initial": 9007199254740992},
			{"initial": strings.Repeat("文", 5001)}, {"script": "exec()"},
		},
		"machine": {
			{"id": "amount"}, {"name": ""}, {"states": []string{"待查", "待查"}}, {"states": []string{"bad!"}},
			{"states": []any{}}, {"rules": nil}, {"rules": make([]obj, 257)}, {"initial": "none"},
			{"action": "jump"},
		},
		"rule": {
			{"from": "missing"}, {"to": "missing"}, {"event": "invalid.event"}, {"guard": "amount"},
			{"guard": "absent == 1"}, {"set": obj{"ready": "1"}}, {"set": obj{"query": "'待查'"}},
			{"set": obj{"missing": "true"}}, {"then": true},
		},
		"layer": {{"effect": nil}, {"effect": obj{}}, {"effect": obj{"event": "提交"}}, {"effect": obj{"machine": "query"}}},
		"effect": {
			{"bind": "amount"}, {"enable": "1"}, {"show": "label"}, {"text": true},
			{"set": obj{"unknown": "1"}}, {"set": nil}, {"machine": "unknown"}, {"event": "missing"},
			{"request": nil}, {"eval": "alert()"}, {"transition": obj{"kind": "fade", "duration": 79}},
			{"transition": obj{"kind": "left", "duration": 1201}},
			{"transition": obj{"kind": "up", "duration": 250.5}},
			{"transition": obj{"kind": "move", "duration": 300}},
			{"transition": obj{"kind": "left", "duration": 300, "url": "example"}},
		},
		"request": {
			{"api": "https://invalid.example/"}, {"api": "prototype"}, {"params": obj{"__proto__": "1"}},
			{"params": obj{"v": "missing"}}, {"params": []any{}}, {"map": obj{"query": "x"}},
			{"map": obj{"amount": "a.__proto__.b"}}, {"map": obj{"label": "x..y"}},
			{"map": obj{"label": "items.01.title"}},
			{"map": obj{"label": "a." + strings.Repeat("b.", 15) + "c"}}, {"map": obj{"label": "a[0]"}},
			{"error": "amount"}, {"error": "label"}, {"failure": "none"}, {"success": "none"},
			{"url": "bad"},
		},
	} {
		for i, patch := range patches {
			t.Run(fmt.Sprintf("%s-%d", section, i), func(t *testing.T) {
				d, m, r, l, e, q := logicFixture()
				targets := map[string]obj{"root": d, "variable": d["variables"].([]obj)[0], "machine": m, "rule": r, "layer": l, "effect": e, "request": q}
				maps.Copy(targets[section], patch)
				checkLogicDesign(t, d, false)
			})
		}
	}
}
