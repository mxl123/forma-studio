package main

import (
	"encoding/json"
	"strings"
)

// Cards are loaded only as they approach the viewport. Read the saved
// revision under the same membership check as the editor, never the live
// draft. Omit the document, requests, event rules and inline image payloads.
func projectCover(q *request) (any, error) {
	var raw []byte
	err := q.tx.QueryRowContext(q.Context(), `SELECT r.design FROM revisions r JOIN projects p ON p.id=r.project AND p.version=r.version WHERE p.id=?`, q.project).Scan(&raw)
	if err != nil {
		return nil, err
	}
	return compactCover(raw)
}

func compactCover(raw []byte) (any, error) {
	type object = map[string]any
	var source struct {
		Pages     []json.RawMessage `json:"pages"`
		Groups    []object          `json:"groups,omitempty"`
		Variables []object          `json:"variables,omitempty"`
		Machines  []object          `json:"machines,omitempty"`
	}
	if err := json.Unmarshal(raw, &source); err != nil {
		return nil, err
	}
	// Keep payload size independent of large paragraphs and pasted images.
	shorten := func(o object, key string) {
		if s, ok := o[key].(string); ok && len(s) > 100 {
			r := []rune(s)
			if len(r) > 100 {
				o[key] = string(r[:100])
			}
		}
	}
	for _, v := range source.Variables {
		shorten(v, "initial")
	}
	for _, m := range source.Machines {
		m["rules"] = []object{}
		m["states"] = []any{m["initial"]}
	}
	previews := make([]object, 0, 3)
	for _, page := range source.Pages {
		var p object
		if err := json.Unmarshal(page, &p); err != nil {
			return nil, err
		}
		layers, _ := p["elements"].([]any)
		visible := layers[:0]
		for _, item := range layers {
			layer := item.(object)
			if layer["hidden"] == true {
				continue
			}
			delete(layer, "name")
			delete(layer, "groupId")
			delete(layer, "locked")
			delete(layer, "hidden")
			delete(layer, "link")
			if strings.HasPrefix(str(layer["src"]), "data:") {
				delete(layer, "src")
			}
			shorten(layer, "text")
			if e, ok := layer["effect"].(object); ok {
				for k := range e {
					if k != "text" && k != "show" && k != "bind" {
						delete(e, k)
					}
				}
			}
			visible = append(visible, layer)
			if len(visible) == 72 {
				break
			}
		}
		if len(visible) == 0 {
			continue
		}
		p["elements"] = visible
		previews = append(previews, p)
		if len(previews) == 3 {
			break
		}
	}
	result := object{"pages": previews}
	if len(source.Groups) > 0 {
		result["groups"] = source.Groups
	}
	if len(source.Variables) > 0 {
		result["variables"] = source.Variables
	}
	if len(source.Machines) > 0 {
		result["machines"] = source.Machines
	}
	return result, nil
}
