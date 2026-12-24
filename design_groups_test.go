package main

import (
	"encoding/json"
	"fmt"
	"maps"
	"strings"
	"testing"
)

func selectionLayer(id, kind string) obj {
	return obj{"id": id, "type": "button", "x": 20, "y": 100, "w": 100, "h": 48, "behavior": obj{"kind": kind, "group": "topic"}}
}

func selectionDesign(layers ...obj) obj {
	d := testDesign()
	d["groups"] = []obj{{"id": "topic", "name": "兴趣方向", "min": 0, "max": 1, "activeBg": "#0055ff", "activeColor": "#ffffffff", "requireChange": false}}
	if layers != nil {
		d["pages"].([]obj)[0]["elements"] = layers
	}
	return d
}

func TestSelectionContract(t *testing.T) {
	check := func(d obj, valid bool) {
		t.Helper()
		raw, err := json.Marshal(d)
		if err != nil {
			t.Fatal(err)
		}
		if err := validateDesign(raw); (err == nil) != valid {
			t.Errorf("expected valid=%v, got %v for %.400s", valid, err, raw)
		}
	}
	check(testDesign(), true)
	check(selectionDesign(), true)
	for _, kind := range strings.Fields("option count hint submit discard reset values saved clear") {
		layer := selectionLayer("action", kind)
		layer["link"] = "p1"
		check(selectionDesign(layer), true)
	}
	for _, extra := range []obj{
		{"script": "alert()"}, {"Groups": []obj{}}, {"groups": nil}, {"groups": obj{}}, {"groups": []any{nil}},
		{"groups": []obj{{"id": "a", "name": "名", "max": 1}}},
		{"groups": []obj{{"id": "a", "name": "名", "min": 0}}},
	} {
		d := selectionDesign()
		maps.Copy(d, extra)
		check(d, false)
	}
	for _, patch := range []obj{
		{"id": "a:b"}, {"id": strings.Repeat("a", 65)}, {"name": " "}, {"name": strings.Repeat("选", 61)},
		{"min": -1}, {"min": 2}, {"min": 0.5}, {"max": 0}, {"max": 101}, {"max": 1.5}, {"max": "2"},
		{"activeBg": "red"}, {"activeColor": "#fff"}, {"activeColor": nil}, {"requireChange": "true"},
		{"requireChange": nil}, {"Name": "test"}, {"eval": "alert()"},
	} {
		d := selectionDesign()
		maps.Copy(d["groups"].([]obj)[0], patch)
		check(d, false)
	}
	group := selectionDesign()["groups"].([]obj)[0]
	d := testDesign()
	d["groups"] = []obj{group, group}
	check(d, false)
	groups := make([]obj, 65)
	for i := range groups {
		groups[i] = obj{"id": fmt.Sprint(i), "name": strings.Repeat("选", 60), "min": 100, "max": 100}
	}
	d["groups"] = groups[:64]
	check(d, true)
	d["groups"] = groups
	check(d, false)
	for _, bad := range []any{
		nil, true, "option", []any{}, obj{}, obj{"group": "topic"}, obj{"kind": "option"},
		obj{"group": "missing", "kind": "option"}, obj{"group": "topic", "kind": "script"},
		obj{"group": "topic", "kind": "option", "value": ""}, obj{"group": "topic", "kind": "option", "value": "a.b"},
		obj{"group": "topic", "kind": "option", "initial": 0}, obj{"group": "topic", "kind": "option", "Initial": true},
		obj{"group": "topic", "kind": "option", "onClick": "alert()"},
		obj{"group": "topic", "kind": "count", "value": "n"}, obj{"group": "topic", "kind": "submit", "initial": false},
	} {
		layer := selectionLayer("action", "option")
		layer["behavior"] = bad
		check(selectionDesign(layer), false)
	}
	one, copy, other := selectionLayer("one", "option"), selectionLayer("copy", "option"), selectionLayer("other", "option")
	one["behavior"].(obj)["initial"] = true
	copy["behavior"].(obj)["value"] = "one"
	copy["behavior"].(obj)["initial"] = true
	other["behavior"].(obj)["initial"] = false
	d = selectionDesign(one, copy, other)
	check(d, true)
	one["behavior"].(obj)["initial"] = false
	other["behavior"].(obj)["initial"] = true
	check(d, false) // "copy" still selects "one".
	delete(d, "groups")
	check(d, false)
}

func TestSelectionCanvasValidation(t *testing.T) {
	f := newAPIFixture(t, false)
	user := f.register("协同设计")
	path := user.project("兴趣选择")
	layer := selectionLayer("coffee", "option")
	d := selectionDesign(layer)
	draft := obj{"baseVersion": 1, "revision": 0, "design": d}
	change := apiChange(1)
	change["design"] = d
	layer["behavior"].(obj)["group"] = "gone"
	user.expect("POST", path+"/canvas", draft, 400)
	user.expect("PUT", path, change, 400)
	layer["behavior"].(obj)["group"] = "topic"
	user.expect("POST", path+"/canvas", draft, 200)
	change["canvasRevision"] = 1
	d["groups"].([]obj)[0]["min"] = 1
	user.expect("PUT", path, change, 409)
	change["design"] = user.read("GET", path+"/canvas", nil)["design"]
	user.expect("PUT", path, change, 200)
	saved := user.read("GET", path, nil)["design"].(obj)
	if saved["groups"].([]any)[0].(obj)["min"] != float64(0) {
		t.Fatal("saved group differs from shared draft")
	}
}

func TestSelectionVisibility(t *testing.T) {
	layer := selectionLayer("submit", "submit")
	d := selectionDesign(layer)
	check := func(rule any, valid bool) {
		t.Helper()
		layer["visibleWhen"] = rule
		raw, err := json.Marshal(d)
		if err != nil {
			t.Fatal(err)
		}
		if err = validateDesign(raw); (err == nil) != valid {
			t.Errorf("visibleWhen=%v, expected valid=%v, got %v", rule, valid, err)
		}
	}
	for _, condition := range []string{"selected", "unselected", "valid", "invalid", "changed", "unchanged", "empty", "filled"} {
		requiresValue := condition == "selected" || condition == "unselected"
		rule := obj{"group": "topic", "condition": condition}
		check(rule, !requiresValue)
		rule["value"] = "coffee"
		check(rule, requiresValue)
		rule["value"] = "a/b"
		check(rule, false)
	}
	for _, bad := range []any{
		nil, "valid", obj{}, obj{"condition": "valid"}, obj{"group": "gone", "condition": "valid"},
		obj{"group": "topic", "condition": "script"}, obj{"group": "topic", "condition": "filled", "onclick": "alert()"},
		obj{"group": "topic", "condition": "selected", "value": "x", "script": true},
	} {
		check(bad, false)
	}
}
