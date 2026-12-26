package main

import (
	"bytes"
	"database/sql"
	"encoding/json"
	"errors"
)

// Layer patches can replace existing layers on one page. They cannot add,
// remove or reorder layers, or change page or document-level properties.
type canvasLayerPatch struct {
	Page   *int              `json:"page"`
	PageID string            `json:"pageId"`
	Layers []json.RawMessage `json:"layers"`
}

type canvasWrite struct {
	BaseVersion int
	Revision    *int
	Design      json.RawMessage
	LayerPatch  json.RawMessage
}

func (in *canvasWrite) patch() (*canvasLayerPatch, error) {
	if len(in.LayerPatch) == 0 {
		return nil, nil
	}
	var patch canvasLayerPatch
	if in.Design != nil || len(in.LayerPatch) > 64<<10 || decodeCanvasPart(in.LayerPatch, &patch) != nil || patch.Page == nil ||
		*patch.Page < 0 || *patch.Page >= 50 || !idPattern.MatchString(patch.PageID) || len(patch.Layers) == 0 || len(patch.Layers) > 32 {
		return nil, bad("请检查局部画布更新的范围与格式")
	}
	return &patch, nil
}

func decodeCanvasPart(raw []byte, target any) error {
	// RawMessage already verifies a single JSON value. Refuse to accidentally
	// strip future top-level collections when serializing a layer-only edit.
	d := json.NewDecoder(bytes.NewReader(raw))
	d.DisallowUnknownFields()
	return d.Decode(target)
}

// Fetch the exact working copy, never an arbitrary earlier revision. The
// writer still checks baseVersion and revision under the project write lock.
func (q *request) canvasPatchSource(base, seq int) ([]byte, error) {
	var raw []byte
	var err error
	if seq == 0 {
		err = q.tx.QueryRow("SELECT r.design FROM revisions r JOIN projects p ON p.id=r.project AND p.version=r.version WHERE r.project=? AND r.version=?", q.project, base).Scan(&raw)
	} else {
		err = q.tx.QueryRow("SELECT design FROM canvas_drafts WHERE project=? AND version=? AND seq=?", q.project, base, seq).Scan(&raw)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil, staleCanvas
	}
	return raw, err
}

func marshalCanvasPart(v any) (json.RawMessage, error) {
	var out bytes.Buffer
	enc := json.NewEncoder(&out)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(v); err != nil {
		return nil, err
	}
	return bytes.TrimSpace(out.Bytes()), nil
}

// The stored document has already passed validation. Preserve unrelated
// collections and pages as raw JSON. The complete result must pass the same
// schema and project image checks as a full draft before it can be stored.
func (p *canvasLayerPatch) apply(raw []byte) (json.RawMessage, bool, error) {
	var doc struct {
		Pages     []json.RawMessage `json:"pages"`
		Groups    json.RawMessage   `json:"groups,omitempty"`
		Variables json.RawMessage   `json:"variables,omitempty"`
		Machines  json.RawMessage   `json:"machines,omitempty"`
		Guide     json.RawMessage   `json:"guide,omitempty"`
	}
	var page struct {
		ID       string            `json:"id"`
		Name     string            `json:"name"`
		Device   string            `json:"device"`
		Width    float64           `json:"width"`
		Height   float64           `json:"height"`
		Elements []json.RawMessage `json:"elements"`
	}
	if p.Page == nil || *p.Page < 0 || len(raw) > 6<<20 || decodeCanvasPart(raw, &doc) != nil ||
		*p.Page >= len(doc.Pages) || decodeCanvasPart(doc.Pages[*p.Page], &page) != nil || page.ID != p.PageID {
		return nil, false, bad("找不到要更新的画板")
	}
	byID := make(map[string]json.RawMessage, len(p.Layers))
	for _, layer := range p.Layers {
		var item struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(layer, &item) != nil || !idPattern.MatchString(item.ID) || byID[item.ID] != nil {
			return nil, false, bad("图层标识无效或重复")
		}
		byID[item.ID] = layer
	}
	changed := false
	for i, layer := range page.Elements {
		var item struct {
			ID string `json:"id"`
		}
		if json.Unmarshal(layer, &item) != nil {
			return nil, false, bad("请检查画板中的图层")
		}
		if next, ok := byID[item.ID]; ok {
			changed = changed || !sameCanvasSection(layer, next)
			page.Elements[i] = next
			delete(byID, item.ID)
		}
	}
	if len(byID) != 0 {
		return nil, false, bad("要更新的图层不存在")
	}
	if !changed {
		return raw, false, nil
	}
	updated, err := marshalCanvasPart(page)
	if err != nil {
		return nil, false, err
	}
	doc.Pages[*p.Page] = updated
	design, err := marshalCanvasPart(doc)
	return design, true, err
}
