package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestImageBatchReferences(t *testing.T) {
	for _, raw := range []string{
		`{"pages":[{"elements":[{"src":"/api/projects/ab/assets/key"}]}]}`,
		`{"pages":[{"elements":[{"src":"\/api\/projects\/ab\/assets\/key"}]}]}`,
		`{"pages":[{"elements":[{"src":"/api/projects/ab/ass\u0065ts/key"}]}]}`,
	} {
		ids, err := validatedImageIDs("ab", "![图](/api/projects/ab/assets/key) ![图](/api/projects/ab/assets/other)", json.RawMessage(raw))
		if err != nil || len(ids) != 2 {
			t.Fatalf("wrong deduplication: %v %v", ids, err)
		}
		if _, err := validatedImageIDs("cd", "", json.RawMessage(raw)); err == nil {
			t.Fatalf("foreign image allowed with %s", raw)
		}
	}
}

func TestImageTokenBatchOnlyPinsPreviouslyPublished(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("多图文档")
	path := owner.project("批量图像")
	token := owner.token(path, "edit")
	var src []string
	for i := range 3 {
		src = append(src, owner.read("POST", path+"/assets", obj{"data": imageURI(t, "image/png", uint8(11+i))})["src"].(string))
	}
	doc := func(count int) string {
		return "![图](" + strings.Join(src[:count], ")\n![图](") + ")"
	}
	change := apiChange(1)
	change["document"] = doc(2)
	owner.expect("PUT", path, change, 200)
	change = apiChange(2)
	change["document"] = doc(3)
	token.expect("PUT", path, change, 400)
	if owner.read("GET", path, nil)["version"] != float64(2) {
		t.Fatal("failed write advanced the version")
	}
	change["document"] = doc(2)
	token.expect("PUT", path, change, 200)
	link := owner.read("POST", path+"/shares", obj{"baseVersion": 3, "days": 1})
	share := "/shared/" + link["token"].(string)
	anon := apiClient{apiFixture: f}
	for _, s := range src[:2] {
		requireImage(t, anon, share+strings.TrimPrefix(s, "/api"+path), "image/png")
	}
	anon.expect("GET", share+strings.TrimPrefix(src[2], "/api"+path), nil, 404)
}

func BenchmarkValidatedCanvasImageScan(b *testing.B) {
	raw := benchmarkCanvas(b)
	b.ReportAllocs()
	for b.Loop() {
		ids, err := validatedImageIDs("ab", "", raw)
		if err != nil || len(ids) != 0 {
			b.Fatal("unexpected image")
		}
	}
}
