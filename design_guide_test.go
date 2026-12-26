package main

import (
	"encoding/json"
	"testing"
)

func TestDesignGuideSchema(t *testing.T) {
	d := testDesign()
	check := func(g any, max int, want bool) {
		t.Helper()
		d["guide"] = g
		raw, err := json.Marshal(d)
		if err != nil {
			t.Fatal(err)
		}
		if err = validateDesignAt(raw, max); (err == nil) != want {
			t.Errorf("guide %v at v%d: %v", g, max, err)
		}
	}
	check(obj{"kind": "ui"}, 0, true)
	check(obj{"kind": "ui", "sourceVersion": 1}, 0, false)
	check(obj{"kind": "ui", "sourceVersion": 2}, 2, true)
	check(obj{"kind": "figma", "fileKey": "Abcd123", "nodeId": "1-5", "versionId": "820100520089100308"}, 0, true)
	for _, g := range []any{nil, "ui", obj{}, obj{"kind": "ui", "sourceVersion": 0}, obj{"kind": "ui", "sourceVersion": 1.5}, obj{"kind": "ui", "sourceVersion": 3}, obj{"kind": "ui", "project": "other"}, obj{"kind": "figma", "fileKey": "Abcd123", "nodeId": "file://local"}, obj{"kind": "figma", "fileKey": "../other"}, obj{"kind": "figma", "fileKey": "Abcd123", "versionId": 123}, obj{"kind": "figma", "fileKey": "Abcd123", "url": "https://example.org"}, obj{"kind": "figma", "fileKey": "Abcd123", "token": "abc"}} {
		check(g, 2, false)
	}
}

func TestDesignGuideStaysOnNewRevision(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("接稿设计师")
	path := owner.project("设计交付")
	draft := canvasDraft("视觉稿")
	design := draft["design"].(obj)
	design["guide"] = obj{"kind": "ui", "sourceVersion": 2}
	owner.expect("POST", path+"/canvas", draft, 400)
	change := apiChange(1)
	change["design"] = design
	owner.expect("PUT", path, change, 400)
	design["guide"] = obj{"kind": "ui", "sourceVersion": 1}
	owner.read("POST", path+"/canvas", draft)
	delete(change, "design")
	change["canvasRevision"], change["useSyncedCanvas"] = 1, true
	owner.read("PUT", path, change)
	if owner.read("GET", path+"/versions/1", nil)["design"].(obj)["guide"] != nil {
		t.Fatal("prototype changed")
	}
	if owner.read("GET", path+"/versions/2", nil)["design"].(obj)["guide"].(obj)["sourceVersion"] != float64(1) {
		t.Fatal("lost prototype reference")
	}
}
