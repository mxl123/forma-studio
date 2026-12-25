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

func TestCanvasComparison(t *testing.T) {
	const base = `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]},{"id":"b","elements":[]}],"groups":[]}`
	for _, tc := range []struct {
		name  string
		value string
		want  bool
	}{
		{"unchanged", base, true},
		{"reordered object and equivalent number", `{ "groups":[],"pages":[{"elements":[{"x":0.0,"id":"1"},{"id":"2","x":1e0}],"id":"a"},{"id":"b","elements":[]}] }`, true},
		{"changed page", `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]},{"id":"c","elements":[]}],"groups":[]}`, false},
		{"changed layer", `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":3}]},{"id":"b","elements":[]}],"groups":[]}`, false},
		{"page order", `{"pages":[{"id":"b","elements":[]},{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]}],"groups":[]}`, false},
		{"layer order", `{"pages":[{"id":"a","elements":[{"id":"2","x":1},{"id":"1","x":0}]},{"id":"b","elements":[]}],"groups":[]}`, false},
		{"other collection", `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]},{"id":"b","elements":[]}],"machines":[]}`, false},
		{"different group", `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]},{"id":"b","elements":[]}],"groups":[{"id":"g"}]}`, false},
		{"omitted group", `{"pages":[{"id":"a","elements":[{"id":"1","x":0},{"id":"2","x":1}]},{"id":"b","elements":[]}]}`, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			left, right := []byte(base), []byte(tc.value)
			if sameCanvas(left, right) != tc.want || sameCanvas(right, left) != tc.want {
				t.Fatal("wrong semantic comparison")
			}
			if !bytes.Equal(left, []byte(base)) || !bytes.Equal(right, []byte(tc.value)) {
				t.Fatal("comparison mutated input")
			}
		})
	}
}
