package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func BenchmarkMCPReadDocument(b *testing.B) {
	data := benchmarkCanvas(b)
	f := newAPIFixture(b, false)
	owner := f.register("开发")
	id := owner.read("POST", "/projects", obj{"title": "项目", "kind": "web", "document": "# 本次评审范围\n\n" + strings.Repeat("研发和测试均按确认稿执行。\n", 100), "design": json.RawMessage(data)})["id"].(string)
	token := owner.token("/projects/"+id, "read")
	client := mcpCall{api: token.h, project: id, auth: "Bearer " + token.bearer}
	ctx := b.Context()
	for _, path := range []string{"", "/versions/1"} {
		b.Run("read"+path, func(b *testing.B) {
			b.ReportAllocs()
			for b.Loop() {
				got, err := client.read(ctx, path, mcpRead{View: "document"})
				if err != nil {
					b.Fatal(err)
				}
				doc := got.(mcpObject)
				if doc["version"] != float64(1) || doc["document"] == "" || doc["design"] != nil || doc["title"] != "项目" {
					b.Fatal("unexpected projection")
				}
			}
		})
	}
}

func TestDocumentProjection(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("开发")
	first := owner.project("项目")
	second := owner.project("另一个项目")
	owner.expect("PUT", first, apiChange(1), 200)
	reader := owner.token(first, "read")
	for _, spec := range []struct{ path, document string }{{first, "# 需求"}, {first + "/versions/1", "# 产品"}} {
		if got := reader.read("GET", spec.path+"?view=document", nil); got["document"] != spec.document || got["design"] != nil {
			t.Fatal("project design leaked into document projection")
		}
		if got := reader.read("GET", spec.path, nil); got["document"] != spec.document || got["design"] == nil {
			t.Fatal("default token read lost design")
		}
		if got := owner.read("GET", spec.path+"?view=document", nil); got["document"] != spec.document || got["design"] == nil {
			t.Fatal("browser API changed")
		}
	}
	reader.expect("GET", second+"?view=document", nil, 401)
}
