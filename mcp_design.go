package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
)

// Operations address stable IDs. Array indexes are used only as destinations,
// never as selectors, so an earlier reorder cannot redirect a later edit.
type designOperation struct {
	Op           string    `json:"op" jsonschema:"create_page, duplicate_page, update_page, move_page, delete_page, create_layer, update_layer, move_layer, delete_layer or set_link"`
	PageID       string    `json:"pageId" jsonschema:"Page ID (or $alias), new for create_page and duplicate_page"`
	SourcePageID string    `json:"sourcePageId,omitempty" jsonschema:"Required only for duplicate_page. Copy this page (ID or $alias) at this point in the batch. Layer IDs are preserved and self-links follow the copy."`
	LayerID      string    `json:"layerId,omitempty" jsonschema:"Layer ID (or $alias), new for create_layer"`
	Set          mcpObject `json:"set,omitempty" jsonschema:"Fields for create or update, excluding id. For duplicate_page only name is optional. For page creation elements defaults to []. Layer fields include name, locked, hidden and page-local groupId. For update_layer use null to remove an optional property, e.g. groupId to ungroup."`
	Index        *int      `json:"index,omitempty" jsonschema:"Zero-based final order for create, duplicate and move operations. Last layer is on top."`
	X            *int      `json:"x,omitempty" jsonschema:"Absolute left position in pixels for move_layer"`
	Y            *int      `json:"y,omitempty" jsonschema:"Absolute top position in pixels for move_layer"`
	ToPageID     string    `json:"toPageId,omitempty" jsonschema:"Destination page for move_layer, defaults to the source page. Moving to a different page removes groupId."`
	Target       *string   `json:"target,omitempty" jsonschema:"Destination page ID for set_link. Use an empty string to remove the link."`
}

// A missing list preserves its definitions. An explicit [] replaces them with an
// empty list. The SDK's slice schema also accepts JSON null, so reject that
// ambiguity before considering any other edits in the batch.
type designObjectList []mcpObject

func (definitions *designObjectList) UnmarshalJSON(raw []byte) error {
	var list []mcpObject
	if err := json.Unmarshal(raw, &list); err != nil {
		return err
	}
	if list == nil {
		return errors.New("groups、variables、machines 应为数组，清空请传 []")
	}
	*definitions = list
	return nil
}

type designBatch struct {
	BaseVersion int               `json:"baseVersion" jsonschema:"Current saved version read from read_project"`
	Summary     string            `json:"summary" jsonschema:"What this batch accomplishes, 1–500 characters"`
	Operations  []designOperation `json:"operations" jsonschema:"1–500 ordered operations, or [] to change groups, variables or machines only. Refer to design_schema for the field contract."`
	Groups      designObjectList  `json:"groups,omitempty" jsonschema:"Replace all selection groups (0–64). Omit to preserve. Use layer behavior for options, actions and displays. Use visibleWhen for conditional visibility."`
	Variables   designObjectList  `json:"variables,omitempty" jsonschema:"Replace all scalar variables (0–128): id, name, initial. Omit to preserve. Layer effect may bind an input, calculate text or set variables."`
	Machines    designObjectList  `json:"machines,omitempty" jsonschema:"Replace all state machines (0–32): id, name, states, initial, rules. Omit to preserve. Layer effect triggers events and may declare a transition or configured API request."`
	DryRun      *bool             `json:"dryRun,omitempty" jsonschema:"Defaults to true. Set false only after reviewing the proposed edits and obtaining user confirmation."`
	Aliases     map[string]string `json:"aliases,omitempty" jsonschema:"Optional name to stable ID mapping. Use $name in ID fields and link targets."`
	Title       *string           `json:"title,omitempty" jsonschema:"Optional new project title"`
	Document    *string           `json:"document,omitempty" jsonschema:"Optional full replacement Markdown text for this same revision"`
}
type designEditor struct {
	project     string
	pages       []any
	aliases     map[string]string
	copiedBytes int
}

func (e *designEditor) id(value string) (string, error) {
	if key, ok := strings.CutPrefix(value, "$"); ok {
		id, found := e.aliases[key]
		if !found {
			return "", fmt.Errorf("找不到别名 %.64s", value)
		}
		return id, nil
	}
	if !idPattern.MatchString(value) {
		return "", fmt.Errorf("无效的 ID %.64s", value)
	}
	return value, nil
}

func findObject(items []any, id string) (int, mcpObject) {
	for i, item := range items {
		obj := item.(mcpObject)
		if obj["id"] == id {
			return i, obj
		}
	}
	return -1, nil
}

func place(items []any, value mcpObject, index *int) ([]any, error) {
	i := len(items)
	if index != nil {
		i = *index
	}
	if i < 0 || i > len(items) {
		return nil, fmt.Errorf("index 应为 0–%d", len(items))
	}
	return slices.Insert(items, i, any(value)), nil
}

func (e *designEditor) layerFields(layer mcpObject) error {
	if value, present := layer["groupId"]; present {
		id, err := e.id(str(value))
		if err != nil {
			return fmt.Errorf("groupId: %w", err)
		}
		layer["groupId"] = id
	}
	for _, prop := range []string{"behavior", "visibleWhen"} {
		b, _ := layer[prop].(mcpObject)
		for _, field := range []string{"group", "value"} {
			if value, present := b[field]; present {
				id, err := e.id(str(value))
				if err != nil {
					return fmt.Errorf("%s.%s: %w", prop, field, err)
				}
				b[field] = id
			}
		}
	}
	if value := str(layer["link"]); value != "" {
		id, err := e.id(value)
		if err != nil {
			return err
		}
		layer["link"] = id
	}
	if src := str(layer["src"]); src != "" {
		prefix := imagePrefix(e.project)
		if id, ok := strings.CutPrefix(src, "asset:"); ok {
			src = prefix + id
			layer["src"] = src
		}
		if strings.HasPrefix(src, "/api/") && (!strings.HasPrefix(src, prefix) || !idPattern.MatchString(strings.TrimPrefix(src, prefix))) {
			return errors.New("请使用当前项目的 asset:图片ID")
		}
	}
	return nil
}

func (e *designEditor) duplicatePage(op designOperation, id string) (string, error) {
	sourceID, err := e.id(op.SourcePageID)
	if err != nil {
		return "", err
	}
	_, source := findObject(e.pages, sourceID)
	if source == nil {
		return "", fmt.Errorf("找不到来源页面 %s", sourceID)
	}
	if op.Set != nil && (len(op.Set) != 1 || !validText(str(op.Set["name"]), 80)) {
		return "", errors.New("duplicate_page 的 set 仅允许提供 1–80 字的 name")
	}
	if len(e.pages) >= 50 || len(source["elements"].([]any)) > 300 {
		return "", errors.New("复制时请确保总页数不超过 50 且来源页不超过 300 个图层")
	}
	// Bound cumulative expansion before allocating each independent tree.
	// Even deleted copies count. Existing inline images are still references
	// here and are separately budgeted by restoreMCPImages before the save.
	var raw bytes.Buffer
	enc := json.NewEncoder(&raw)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(source); err != nil {
		return "", err
	}
	e.copiedBytes += raw.Len() - 1 // Encoder adds a trailing newline.
	if e.copiedBytes > 6<<20 {
		return "", errors.New("单批累计复制内容超过 6 MiB，请减少复制次数或分批操作")
	}
	var page mcpObject
	if err := json.Unmarshal(raw.Bytes(), &page); err != nil {
		return "", err
	}
	page["id"] = id
	if op.Set != nil {
		page["name"] = op.Set["name"]
	}
	for _, item := range page["elements"].([]any) {
		layer := item.(mcpObject)
		if layer["link"] == sourceID {
			layer["link"] = id
		}
	}
	e.pages, err = place(e.pages, page, op.Index)
	return sourceID + " → " + id, err
}

func (e *designEditor) apply(op designOperation) (string, error) {
	pageID, err := e.id(op.PageID)
	if err != nil {
		return "", err
	}
	pageIndex, page := findObject(e.pages, pageID)
	pageOp := strings.HasSuffix(op.Op, "_page")
	if pageOp && op.LayerID != "" {
		return "", errors.New("页面操作不接受 layerId")
	}
	duplicate := op.Op == "duplicate_page"
	if duplicate != (op.SourcePageID != "") {
		return "", errors.New("仅 duplicate_page 需要 sourcePageId")
	}
	writes := strings.HasPrefix(op.Op, "create_") || strings.HasPrefix(op.Op, "update_")
	if !duplicate && (writes != (len(op.Set) > 0) || !writes && op.Set != nil) {
		return "", errors.New("创建和更新需要非空 set，复制可指定 name，其他操作不接受 set")
	}
	if _, ok := op.Set["id"]; ok {
		return "", errors.New("请在 pageId 或 layerId 指定 ID，禁止通过 set 修改")
	}
	if (op.Op == "set_link") != (op.Target != nil) {
		return "", errors.New("仅 set_link 需要 target，取消跳转请用空字符串")
	}
	if op.Op != "move_layer" && (op.ToPageID != "" || op.X != nil || op.Y != nil) {
		return "", errors.New("仅 move_layer 接受 toPageId、x 和 y，其余位置请写入 set")
	}
	if op.Index != nil && !duplicate && !strings.HasPrefix(op.Op, "create_") && !strings.HasPrefix(op.Op, "move_") {
		return "", errors.New("只有创建、复制和移动操作接受 index")
	}
	if op.Op == "create_page" || duplicate {
		if page != nil {
			return "", fmt.Errorf("页面 %s 已存在", pageID)
		}
		if duplicate {
			return e.duplicatePage(op, pageID)
		}
		page = op.Set
		page["id"] = pageID
		if _, present := page["elements"]; !present {
			page["elements"] = []any{}
		}
		layers, ok := page["elements"].([]any)
		if !ok || len(layers) > 300 {
			return "", errors.New("elements 必须是 0–300 个图层的数组")
		}
		ids := map[string]bool{}
		for j, item := range layers {
			layer, _ := item.(mcpObject)
			id, err := e.id(str(layer["id"]))
			if err != nil || ids[id] {
				return "", fmt.Errorf("第 %d 个图层 ID 无效或重复", j+1)
			}
			ids[id] = true
			layer["id"] = id
			if err := e.layerFields(layer); err != nil {
				return "", err
			}
		}
		e.pages, err = place(e.pages, page, op.Index)
		return pageID, err
	}
	if page == nil {
		return "", fmt.Errorf("找不到页面 %s", pageID)
	}
	switch op.Op {
	case "update_page":
		for k, v := range op.Set {
			if !oneOf(k, "name device width height") {
				return "", fmt.Errorf("不可通过 update_page 改动 %.64s，请用图层操作修改 elements", k)
			}
			page[k] = v
		}
		return pageID, nil
	case "delete_page":
		e.pages = slices.Delete(e.pages, pageIndex, pageIndex+1)
		return pageID, nil
	case "move_page":
		if op.Index == nil {
			return "", errors.New("move_page 需要 index")
		}
		e.pages, err = place(slices.Delete(e.pages, pageIndex, pageIndex+1), page, op.Index)
		return pageID, err
	case "create_layer", "update_layer", "move_layer", "delete_layer", "set_link":
	default:
		return "", fmt.Errorf("不支持操作 %.64s，请查阅 design_schema", op.Op)
	}
	layerID, err := e.id(op.LayerID)
	if err != nil {
		return "", err
	}
	layers := page["elements"].([]any)
	layerIndex, layer := findObject(layers, layerID)
	if op.Op != "create_layer" && layer == nil {
		return "", fmt.Errorf("页面 %s 没有图层 %s", pageID, layerID)
	}
	ref := pageID + "/" + layerID
	switch op.Op {
	case "create_layer":
		if layer != nil {
			return "", fmt.Errorf("图层 %s 已存在", ref)
		}
		layer = op.Set
		layer["id"] = layerID
		if err = e.layerFields(layer); err == nil {
			page["elements"], err = place(layers, layer, op.Index)
		}
	case "update_layer":
		for key, value := range op.Set {
			if value == nil {
				if !oneOf(key, "name locked hidden groupId text color bg size weight radius align src shade link icon behavior visibleWhen effect animation") {
					return "", fmt.Errorf("不允许删除属性 %.64s", key)
				}
				delete(layer, key)
			} else {
				layer[key] = value
			}
		}
		err = e.layerFields(layer)
	case "set_link":
		if *op.Target == "" {
			delete(layer, "link")
		} else {
			layer["link"], err = e.id(*op.Target)
		}
	case "delete_layer":
		page["elements"] = slices.Delete(layers, layerIndex, layerIndex+1)
	case "move_layer":
		if op.Index == nil && op.ToPageID == "" && op.X == nil && op.Y == nil {
			return "", errors.New("请指定 index、toPageId、x 或 y")
		}
		if op.X != nil {
			layer["x"] = *op.X
		}
		if op.Y != nil {
			layer["y"] = *op.Y
		}
		dest := page
		if op.ToPageID != "" {
			id, err := e.id(op.ToPageID)
			if err != nil {
				return "", err
			}
			if id != pageID {
				_, dest = findObject(e.pages, id)
				if dest == nil {
					return "", fmt.Errorf("找不到目标页面 %s", id)
				}
				if _, found := findObject(dest["elements"].([]any), layerID); found != nil {
					return "", fmt.Errorf("目标页已有图层 %s", layerID)
				}
				// A matching group ID on a different page is an unrelated group.
				delete(layer, "groupId")
				ref += " → " + id
			}
		}
		if op.Index != nil || dest["id"] != pageID {
			page["elements"] = slices.Delete(layers, layerIndex, layerIndex+1)
			dest["elements"], err = place(dest["elements"].([]any), layer, op.Index)
		}
	}
	return ref, err
}

func (e *designEditor) checkLinks() error {
	pages := map[string]bool{}
	for _, p := range e.pages {
		pages[str(p.(mcpObject)["id"])] = true
	}
	for _, p := range e.pages {
		page := p.(mcpObject)
		for _, l := range page["elements"].([]any) {
			layer := l.(mcpObject)
			if target := str(layer["link"]); target != "" && !pages[target] {
				return fmt.Errorf("%s/%s 指向不存在的页面 %.64s，请在同一批中创建目标、清除或改写跳转", page["id"], layer["id"], target)
			}
		}
	}
	return nil
}

// This private handler is never mounted on a public route. Exercise the
// same transactional validation as a real save, including pending live edits,
// asset ownership and current scope. Returning a non-nil error unconditionally
// makes dispatch roll back before commit, audit publication or notifications.
func (s *store) mcpPreview(w http.ResponseWriter, r *http.Request) {
	call, ok := r.Context().Value(mcpKey{}).(mcpCall)
	if !ok || r.Method != "PUT" || r.Header.Get("Authorization") == "" {
		respond(w, nil, forbidden)
		return
	}
	r.SetPathValue("id", call.project)
	r.Body = http.MaxBytesReader(w, r.Body, 8<<20)
	success := errors.New("rollback successful preview")
	_, err := s.dispatch(r, "editor", true, func(q *request) (any, error) {
		if _, err := saveProject(q); err != nil {
			return nil, err
		}
		return nil, success
	})
	if errors.Is(err, success) {
		err = nil
	}
	respond(w, nil, err)
}

// The working copy is private to the request. Only a successful final PUT can
// persist it, after rechecking the live role, version and pending edits under
// the same writer lock as the revision and audit event.
func mcpApplyDesign(ctx context.Context, c mcpCall, in designBatch) (any, error) {
	if !validText(in.Summary, 500) || in.Operations == nil || len(in.Operations) > 500 || len(in.Operations) == 0 && in.Groups == nil && in.Variables == nil && in.Machines == nil {
		return nil, errors.New("请提供 1–500 字说明与 1–500 个操作，仅修改 groups、variables 或 machines 时可传空操作数组")
	}
	if len(in.Groups) > 64 {
		return nil, errors.New("最多指定 64 个选择组")
	}
	if len(in.Variables) > 128 || len(in.Machines) > 32 {
		return nil, errors.New("最多指定 128 个变量和 32 个状态机")
	}
	if len(in.Aliases) > 500 {
		return nil, errors.New("最多指定 500 个别名")
	}
	for name, id := range in.Aliases {
		if !idPattern.MatchString(name) || !idPattern.MatchString(id) {
			return nil, errors.New("别名和对应 ID 应为 1–64 位英文字母、数字、短横线或下划线")
		}
	}
	var current projectDetail
	if err := c.request(ctx, "GET", "", nil, &current); err != nil {
		return nil, err
	}
	if current.Version != in.BaseVersion {
		return nil, fmt.Errorf("HTTP 409: 当前已是 v%d，请重读并合并修改", current.Version)
	}
	if current.Role != "editor" {
		return nil, forbidden
	}
	var design mcpObject
	if err := json.Unmarshal(current.Design, &design); err != nil {
		return nil, err
	}
	refs := maskMCPImages(design)
	before, err := json.Marshal(design)
	if err != nil {
		return nil, err
	}
	ed := designEditor{project: c.project, pages: design["pages"].([]any), aliases: in.Aliases}
	changes := make([]string, 0, len(in.Operations))
	if in.Groups != nil {
		for i, group := range in.Groups {
			id, err := ed.id(str(group["id"]))
			if err != nil {
				return nil, fmt.Errorf("第 %d 个选择组: %w", i+1, err)
			}
			group["id"] = id
		}
	}
	for _, field := range []struct {
		key  string
		list designObjectList
	}{{"groups", in.Groups}, {"variables", in.Variables}, {"machines", in.Machines}} {
		if field.list != nil {
			design[field.key] = field.list
			changes = append(changes, fmt.Sprintf("%s %d", field.key, len(field.list)))
		}
	}
	for i, op := range in.Operations {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		ref, err := ed.apply(op)
		if err != nil {
			return nil, fmt.Errorf("操作 %d (%.32s): %w", i+1, op.Op, err)
		}
		changes = append(changes, op.Op+" "+ref)
	}
	if err := ed.checkLinks(); err != nil {
		return nil, err
	}
	design["pages"] = ed.pages
	after, err := json.Marshal(design)
	if err != nil {
		return nil, err
	}
	if bytes.Equal(before, after) && (in.Title == nil || strings.TrimSpace(*in.Title) == current.Title) && (in.Document == nil || *in.Document == current.Document) {
		return nil, errors.New("内容未变化，无需创建版本")
	}
	titleChanged := in.Title != nil && strings.TrimSpace(*in.Title) != current.Title
	if in.Title != nil {
		current.Title = *in.Title
	}
	if in.Document != nil {
		current.Document = *in.Document
	}
	if err := restoreMCPImages(design, refs); err != nil {
		return nil, err
	}
	var raw bytes.Buffer
	enc := json.NewEncoder(&raw)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(design); err != nil {
		return nil, err
	}
	proposal := change{Title: current.Title, Document: &current.Document, Design: bytes.TrimSpace(raw.Bytes())}
	if err := proposal.validateAt(in.BaseVersion); err != nil {
		return nil, fmt.Errorf("批处理结果无效: %w", err)
	}
	report, err := c.inspectPrototype(ctx, proposal.Design, "", "", true)
	if err != nil {
		return nil, err
	}
	dry := in.DryRun == nil || *in.DryRun
	result := mcpObject{"dryRun": dry, "baseVersion": in.BaseVersion, "changes": changes, "inspection": report,
		"titleChanged": titleChanged, "documentSupplied": in.Document != nil,
		"version": current.Version, "status": current.Status, "proposedVersion": current.Version + 1}
	payload := mcpObject{"baseVersion": in.BaseVersion, "title": proposal.Title, "document": proposal.Document, "design": proposal.Design, "summary": in.Summary}
	if dry {
		// Override the request-local copy only. No path from a dry run can
		// reach the committing route even if later middleware is changed.
		c.api = c.preview
		if err := c.request(ctx, "PUT", "", payload, nil); err != nil {
			return nil, err
		}
		return result, nil
	}
	var saved projectInfo
	if err := c.request(ctx, "PUT", "", payload, &saved); err != nil {
		return nil, err
	}
	result["version"] = saved.Version
	result["status"] = saved.Status
	return result, nil
}
