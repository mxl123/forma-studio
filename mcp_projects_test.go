package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMultiProjectMCP(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, dev := f.register("设计师"), f.register("开发者")
	a, b, other := owner.project("移动版"), owner.project("桌面版"), owner.project("其他项目")
	id := func(path string) string { return strings.TrimPrefix(path, "/projects/") }
	grant := func(path, role string) {
		owner.expect("POST", path+"/members", obj{"name": "开发者", "role": role}, 200)
	}
	grant(a, "editor")
	grant(b, "viewer")
	form := func(ids ...string) obj {
		return obj{"name": "跨端设计", "scope": "edit", "days": 7, "projectIds": ids}
	}
	dev.expect("POST", a+"/tokens", form(id(a), id(a)), 400)
	dev.expect("POST", a+"/tokens", form(id(b)), 400)
	dev.expect("POST", a+"/tokens", form(id(a), id(b)), 403)
	dev.expect("POST", a+"/tokens", form(id(a), id(other)), 403)
	if len(dev.list(a+"/tokens")) != 0 {
		t.Fatal("partial token issued")
	}
	grant(b, "editor")
	raw := dev.read("POST", a+"/tokens", form(id(b), id(a)))["token"].(string)
	token := apiClient{apiFixture: f, bearer: raw}
	token.expect("GET", a, nil, 200)
	token.expect("GET", b, nil, 200)
	token.expect("GET", other, nil, 401)
	token.expect("GET", "/projects", nil, 403)
	probe := newMCPProbe(t, token)
	tools, err := probe.client.ListTools(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, tool := range tools.Tools {
		if tool.Name == "list_projects" {
			continue
		}
		schema, _ := json.Marshal(tool.InputSchema)
		if !strings.Contains(string(schema), "projectId") {
			t.Fatalf("projectId missing from %s", tool.Name)
		}
	}
	if projects := probe.read("list_projects", obj{})["projects"].([]any); len(projects) != 2 {
		t.Fatal(projects)
	}
	probe.fails("read_project", obj{}, "projectId")
	probe.fails("read_project", obj{"projectId": id(other)}, "未授权")
	probe.fails("read_image", obj{"assetId": "x"}, "projectId")
	for _, path := range []string{a, b} {
		if got := probe.read("read_project", obj{"projectId": id(path), "view": "outline"})["id"]; got != id(path) {
			t.Fatalf("wrong target %v", got)
		}
	}
	save := obj{"baseVersion": 1, "summary": "同步设计", "document": "# 移动端"}
	probe.fails("update_project", save, "projectId")
	save["projectId"] = id(a)
	probe.read("update_project", save)
	if dev.read("GET", a, nil)["document"] != "# 移动端" || dev.read("GET", b, nil)["document"] != "# 产品" {
		t.Fatal("write crossed project boundary")
	}
	grant(b, "viewer")
	save["projectId"] = id(b)
	probe.fails("update_project", save, "权限")
	row := dev.list(a + "/tokens")[0]
	if row["multiProject"] != true {
		t.Fatal("grant not identified")
	}
	dev.expect("DELETE", a+"/tokens/"+row["id"].(string), nil, 200)
	token.expect("GET", a, nil, 401)
	token.expect("GET", b, nil, 200)
	if projects := probe.read("list_projects", obj{})["projects"].([]any); len(projects) != 1 {
		t.Fatal(projects)
	}
	probe.fails("read_project", obj{}, "projectId")
	probe.fails("read_project", obj{"projectId": id(a)}, "未授权")
	probe.read("read_project", obj{"projectId": id(b)})
}
