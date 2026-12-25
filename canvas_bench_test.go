package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"testing"
)

func benchmarkCanvas(b *testing.B) []byte {
	b.Helper()
	type layer struct {
		ID     string `json:"id"`
		Type   string `json:"type"`
		X      int    `json:"x"`
		Y      int    `json:"y"`
		W      int    `json:"w"`
		H      int    `json:"h"`
		Text   string `json:"text"`
		Name   string `json:"name"`
		Align  string `json:"align"`
		Weight int    `json:"weight"`
		Size   int    `json:"size"`
		Color  string `json:"color"`
	}
	pages := []map[string]any{}
	for p := range 50 {
		layers := make([]layer, 300)
		for l := range layers {
			layers[l] = layer{fmt.Sprintf("l%d", l), "text", l % 10 * 144, l / 10 * 34, 144, 32, fmt.Sprintf("待审批 · 产品方案与研发交付 %d-%d", p, l), "版本评审", "left", 500, 16, "#333333"}
		}
		pages = append(pages, map[string]any{"id": fmt.Sprintf("p%d", p), "name": fmt.Sprintf("项目评审 %d", p), "width": 1440, "height": 1080, "device": "web", "elements": layers})
	}
	raw, err := json.Marshal(map[string]any{"pages": pages})
	if err != nil {
		b.Fatal(err)
	}
	if err := validateDesign(raw); err != nil {
		b.Fatal(err)
	}
	return raw
}

func BenchmarkCanvasMatch(b *testing.B) {
	left := benchmarkCanvas(b)
	right := bytes.Clone(left)
	changed := bytes.Replace(left, []byte(`"x":0`), []byte(`"x":1`), 1)
	reordered := bytes.Replace(left, []byte(`"x":0,"y":0`), []byte(`"y":0,"x":0`), 1)
	for _, input := range []struct {
		name  string
		other []byte
		want  bool
	}{
		{"same", right, true}, {"changed", changed, false}, {"reordered", reordered, true},
	} {
		b.Run(input.name, func(b *testing.B) {
			b.ReportAllocs()
			b.SetBytes(int64(len(left)))
			for b.Loop() {
				if sameCanvas(left, input.other) != input.want {
					b.Fatal("wrong comparison")
				}
			}
		})
	}
}

func TestSameCanvasSnapshot(t *testing.T) {
	a := []byte(`{"pages":[{"name":"详情","width":320}]}`)
	for _, v := range []struct {
		raw  string
		same bool
	}{
		{string(a), true},
		{`{ "pages": [{"width":320.0,"name":"详情"}] }`, true},
		{`{"pages":[{"name":"详情","width":321}]}`, false},
		{`{"pages":[]}`, false},
	} {
		if sameCanvas(a, []byte(v.raw)) != v.same {
			t.Errorf("sameCanvas(%s, %s) != %t", a, v.raw, v.same)
		}
	}
}
