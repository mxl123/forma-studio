package main

import (
	"encoding/json"
	"maps"
	"testing"
)

func animationFixture() obj {
	return obj{"trigger": "enter", "duration": 640, "delay": 80, "easing": "ease-out", "iterations": 1,
		"frames": []obj{
			{"at": 0, "x": -14, "y": 8, "scale": 80, "rotate": -45, "opacity": 0},
			{"at": 78, "x": 0, "y": -2, "scale": 106, "rotate": 5, "opacity": 100},
			{"at": 100, "x": 0, "y": 0, "scale": 100, "rotate": 0, "opacity": 100},
		}}
}
func TestLayerAnimationSchema(t *testing.T) {
	check := func(kind string, animation any, want bool) {
		t.Helper()
		d := testDesign()
		d["pages"].([]obj)[0]["elements"] = []obj{{"id": "hero", "type": kind, "x": 10, "y": 20, "w": 30, "h": 40, "animation": animation}}
		raw, err := json.Marshal(d)
		if err != nil {
			t.Fatal(err)
		}
		if err = validateDesign(raw); (err == nil) != want {
			t.Errorf("kind %q animation %v want %v, got %v", kind, animation, want, err)
		}
	}
	check("button", animationFixture(), true)
	check("hotspot", animationFixture(), false)
	check("input", animationFixture(), true)
	check("button", nil, false)
	tap := animationFixture()
	tap["trigger"] = "tap"
	check("input", tap, false)
	check("image", tap, true)
	for _, patch := range []obj{{"trigger": "hover"}, {"duration": 159}, {"delay": -1}, {"duration": 10001}, {"iterations": 0}, {"iterations": 4}, {"easing": "url(...)"},
		{"frames": nil}, {"frames": []obj{}}, {"frames": make([]obj, 13)}, {"html": true}} {
		a := animationFixture()
		maps.Copy(a, patch)
		check("button", a, false)
	}
	for _, patch := range []obj{{"at": 0}, {"at": 100}, {"at": 0.5}, {"x": -3001}, {"y": 3001}, {"scale": 0}, {"rotate": 1081}, {"opacity": 101}, {"easing": "ease"}, {"rotate": "1turn"}} {
		a := animationFixture()
		maps.Copy(a["frames"].([]obj)[1], patch)
		check("text", a, false)
	}
	for _, i := range []int{0, 2} {
		a := animationFixture()
		a["frames"].([]obj)[i]["at"] = i + 1
		check("icon", a, false)
	}
	a := animationFixture()
	a["frames"].([]obj)[2]["opacity"] = 0
	check("button", a, false)
}

func TestMCPLayerAnimationLifecycle(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("动效设计师")
	path := owner.project("首次进入")
	editor := newMCPProbe(t, owner.token(path, "edit"))
	layer := obj{"type": "text", "x": 18, "y": 94, "w": 188, "h": 54, "text": "探索", "animation": animationFixture()}
	op := obj{"op": "create_layer", "pageId": "p1", "layerId": "heading", "set": layer}
	batch := obj{"baseVersion": 1, "summary": "标题进入", "operations": []obj{op}}
	peek := editor.read("apply_design", batch)["inspection"].(obj)
	if peek["pages"].([]any)[0].(obj)["animatedLayerCount"] != float64(1) || len(owner.list(path+"/versions")) != 1 {
		t.Fatal("animation preview", peek)
	}
	batch["dryRun"] = false
	editor.read("apply_design", batch)
	query := obj{"pageId": "p1", "layerId": "heading"}
	if editor.read("inspect_design", query)["layer"].(obj)["animation"].(obj)["duration"] != float64(640) {
		t.Fatal("lost animation")
	}
	op["op"] = "update_layer"
	op["set"] = obj{"animation": nil}
	batch["baseVersion"] = 2
	editor.read("apply_design", batch)
	if editor.read("inspect_design", query)["layer"].(obj)["animation"] != nil {
		t.Fatal("animation not removed")
	}
}
