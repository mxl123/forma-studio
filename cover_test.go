package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestCoverAccessAndMinimization(t *testing.T) {
	f := newAPIFixture(t, false)
	a := f.register("项目库作者")
	b := f.register("预览成员")
	raw, err := os.ReadFile("docs/examples/rooms.json")
	if err != nil {
		t.Fatal(err)
	}
	var data obj
	if err = json.Unmarshal(raw, &data); err != nil {
		t.Fatal(err)
	}
	path := "/projects/" + a.read("POST", "/projects", obj{"title": "研讨室", "kind": "app", "document": "private-content", "design": data["design"]})["id"].(string)
	url := path + "/cover"
	b.expect("GET", url, nil, 404)
	a.token(path, "edit").expect("GET", url, nil, 403)
	anon := apiClient{apiFixture: f}
	anon.expect("GET", url, nil, 401)
	a.expect("POST", path+"/members", obj{"name": "预览成员", "role": "viewer"}, 200)
	card := b.read("GET", url, nil)
	out, _ := json.Marshal(card)
	if len(card["pages"].([]any)) != 2 || len(card["variables"].([]any)) == 0 || len(card["machines"].([]any)[0].(obj)["rules"].([]any)) != 0 {
		t.Fatal("lost cover context")
	}
	for _, key := range []string{"private-content", `"request":`, `"set":`, `"event":`, `"author":`} {
		if strings.Contains(string(out), key) {
			t.Fatalf("unexpected field %s", key)
		}
	}
	a.expect("DELETE", path+"/members/"+b.read("GET", "/me", nil)["id"].(string), nil, 200)
	b.expect("GET", url, nil, 404)
}
func TestCoverBudget(t *testing.T) {
	p := obj{"elements": []any{}}
	for range 100 {
		p["elements"] = append(p["elements"].([]any), obj{"text": strings.Repeat("图", 200), "src": "data:image/png;base64,AAAA"})
	}
	raw, _ := json.Marshal(obj{"pages": []any{p, p, p, p}})
	result, err := compactCover(raw)
	if err != nil {
		t.Fatal(err)
	}
	pages := result.(obj)["pages"].([]obj)
	if len(pages) != 3 {
		t.Fatal("expected at most three pages")
	}
	layers := pages[0]["elements"].([]any)
	if len(layers) != 72 || layers[0].(obj)["src"] != nil || len([]rune(str(layers[0].(obj)["text"]))) != 100 {
		t.Fatal("oversized preview")
	}
}

func TestCoverSkipsHiddenLayersBeforeApplyingLimits(t *testing.T) {
	hidden := obj{"hidden": true, "text": "inactive"}
	skipped := obj{"elements": []obj{hidden}}
	layers := make([]obj, 72)
	for i := range layers {
		layers[i] = hidden
	}
	layers = append(layers, obj{"name": "internal", "text": "visible", "groupId": "card", "locked": true})
	raw, _ := json.Marshal(obj{"pages": []obj{skipped, skipped, skipped, {"elements": layers}}})
	result, err := compactCover(raw)
	if err != nil {
		t.Fatal(err)
	}
	pages := result.(obj)["pages"].([]obj)
	if len(pages) != 1 {
		t.Fatal("all-hidden pages should not consume the page budget", pages)
	}
	found := pages[0]["elements"].([]any)
	if len(found) != 1 || found[0].(obj)["text"] != "visible" || len(found[0].(obj)) != 1 {
		t.Fatal("expected only the visible layer without editor metadata", found)
	}
}
