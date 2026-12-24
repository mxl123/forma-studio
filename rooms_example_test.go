package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

// Keep the import, machine graph and the operator's separate configuration
// consistent. Inspecting a project should never contact an upstream service.
func TestRoomsExample(t *testing.T) {
	raw, err := os.ReadFile("docs/examples/rooms.json")
	if err != nil {
		t.Fatal(err)
	}
	var exported struct {
		Format string
		Design json.RawMessage
	}
	if err := json.Unmarshal(raw, &exported); err != nil || exported.Format != "forma/1" {
		t.Fatalf("invalid export: %v", err)
	}
	if err := validateDesign(exported.Design); err != nil {
		t.Fatal(err)
	}
	t.Setenv("FORMA_SECRET_ROOMS", "test-only-local-rooms-credential")
	cfg, err := readConnectors("docs/examples/rooms-connectors.json")
	if err != nil {
		t.Fatal(err)
	}
	f := newAPIFixture(t, false)
	owner := f.register("研讨室验收")
	path := owner.project("预约导入")
	id := strings.TrimPrefix(path, "/projects/")
	catalog := cfg["YOUR_PROJECT_ID"]
	if len(catalog) != 3 {
		t.Fatal("incomplete room catalog")
	}
	for i := range catalog {
		catalog[i].Project = id
	}
	f.s.connectors = map[string][]connector{id: catalog}
	editor := newMCPProbe(t, owner.token(path, "edit"))
	editor.read("update_project", obj{"baseVersion": 1, "summary": "加载预约示例", "design": exported.Design})
	report := editor.read("inspect_design", obj{})
	if report["issueCount"] != float64(0) || len(report["apiIds"].([]any)) != len(catalog) {
		t.Fatal("invalid room bindings", report["issues"])
	}
}
