package main

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type designFocus struct {
	Version int    `json:"version,omitempty" jsonschema:"Saved revision number, defaults to current"`
	PageID  string `json:"pageId,omitempty" jsonschema:"Filter results to one page. Reachability always starts at the original entry page."`
	LayerID string `json:"layerId,omitempty" jsonschema:"With pageId, inspect one layer and the findings that involve it"`
}
type designIssue struct {
	Code         string `json:"code"`
	PageID       string `json:"pageId,omitempty"`
	LayerID      string `json:"layerId,omitempty"`
	OtherLayerID string `json:"otherLayerId,omitempty"`
	GroupID      string `json:"groupId,omitempty"`
	MachineID    string `json:"machineId,omitempty"`
	Message      string `json:"message"`
}

func (c mcpCall) saved(ctx context.Context, v int) (projectDetail, error) {
	var d projectDetail
	if v < 0 {
		return d, errors.New("版本号应大于零")
	}
	suffix := ""
	if v > 0 {
		suffix = "/versions/" + strconv.Itoa(v)
	}
	err := c.request(ctx, "GET", suffix, nil, &d)
	return d, err
}

func mcpInspectDesign(ctx context.Context, c mcpCall, in designFocus) (any, error) {
	d, err := c.saved(ctx, in.Version)
	if err != nil {
		return nil, err
	}
	report, err := c.inspectPrototype(ctx, d.Design, in.PageID, in.LayerID, d.Role == "editor")
	if err != nil {
		return nil, err
	}
	report["version"] = d.Version
	report["status"] = d.Status
	return report, nil
}

type designRect struct {
	id                       string
	left, top, right, bottom int
	visibleWhen              mcpObject
	show                     showMask
}

func (r designRect) overlaps(other designRect) bool {
	if max(r.left, other.left) >= min(r.right, other.right) || max(r.top, other.top) >= min(r.bottom, other.bottom) {
		return false
	}
	if r.show.excludes(other.show) {
		return false
	}
	// A pair of opposite rules can safely share the same clickable space.
	a, b := r.visibleWhen, other.visibleWhen
	return a == nil || b == nil || a["group"] != b["group"] || a["value"] != b["value"] ||
		oppositeConditions[str(a["condition"])] != b["condition"]
}

// Both callers provide structurally validated designs. Analyze the declared
// click graph, and clip hit testing to the visible part of each artboard.
func (c mcpCall) inspectPrototype(ctx context.Context, raw json.RawMessage, pageID, layerID string, editor bool) (mcpObject, error) {
	if layerID != "" && pageID == "" {
		return nil, errors.New("图层查看需要同时指定 pageId 和 layerId")
	}
	var design mcpObject
	if err := json.Unmarshal(raw, &design); err != nil {
		return nil, err
	}
	maskMCPImages(design)
	domain := newStateDomain(design)
	groups, err := parseGroups(design)
	if err != nil {
		return nil, err
	}
	focusedGroups := map[string]bool{}
	focusedMachines := map[string]bool{}
	apiIDs := []string{}
	seenAPI := map[string]bool{}
	bindings := []mcpObject{}
	bindingCount := 0
	pages := design["pages"].([]any)
	entry := str(pages[0].(mcpObject)["id"])
	routes := map[string][]string{}
	total := 0
	for _, item := range pages {
		page := item.(mcpObject)
		id := str(page["id"])
		seen := map[string]bool{}
		routes[id] = []string{}
		for _, rawLayer := range page["elements"].([]any) {
			total++
			layer := rawLayer.(mcpObject)
			target := str(layer["link"])
			if layer["hidden"] != true && target != "" && !seen[target] {
				routes[id] = append(routes[id], target)
				seen[target] = true
			}
			behavior, _ := layer["behavior"].(mcpObject)
			visibility, _ := layer["visibleWhen"].(mcpObject)
			effect, _ := layer["effect"].(mcpObject)
			if behavior == nil && visibility == nil && effect == nil && layer["animation"] == nil {
				continue
			}
			lid := str(layer["id"])
			// Count all options, even when the requested page only contains
			// a submit button and the choices are on a different page.
			if behavior != nil {
				if err := groups.bind(lid, behavior); err != nil {
					return nil, err
				}
			}
			if pageID != "" && pageID != id || layerID != "" && layerID != lid {
				continue
			}
			if behavior != nil {
				focusedGroups[str(behavior["group"])] = true
			}
			if visibility != nil {
				focusedGroups[str(visibility["group"])] = true
			}
			if id := str(effect["machine"]); id != "" {
				focusedMachines[id] = true
			}
			if request, ok := effect["request"].(mcpObject); ok {
				api := str(request["api"])
				if !seenAPI[api] {
					apiIDs = append(apiIDs, api)
					seenAPI[api] = true
				}
			}
			bindingCount++
			if len(bindings) >= 300 {
				continue
			}
			binding := mcpObject{"pageId": id, "layerId": lid}
			for _, key := range []string{"behavior", "visibleWhen", "effect", "animation", "link", "name", "groupId", "locked", "hidden"} {
				if value, ok := layer[key]; ok && value != "" {
					binding[key] = value
				}
			}
			bindings = append(bindings, binding)
		}
	}
	queue := []string{entry}
	reached := map[string]bool{entry: true}
	for i := 0; i < len(queue); i++ {
		for _, id := range routes[queue[i]] {
			if !reached[id] {
				reached[id] = true
				queue = append(queue, id)
			}
		}
	}
	report := mcpObject{"entryPageId": entry, "pageCount": len(pages), "layerCount": total}
	if design["guide"] != nil {
		report["guide"] = design["guide"]
	}
	list := []mcpObject{}
	issues := []designIssue{}
	count := 0
	record := func(issue designIssue) {
		count++
		if len(issues) < 100 {
			issues = append(issues, issue)
		}
	}
	catalog := map[string]connectorInfo{}
	if editor && len(apiIDs) > 0 {
		var connectors []connectorInfo
		if err := c.request(ctx, "GET", "/connectors", nil, &connectors); err != nil {
			return nil, err
		}
		for _, connector := range connectors {
			catalog[connector.ID] = connector
		}
	}
	if design["variables"] != nil || design["machines"] != nil || design["groups"] != nil || bindingCount > 0 {
		report["bindings"] = bindings
		report["bindingCount"] = bindingCount
		report["bindingsTruncated"] = bindingCount > len(bindings)
		report["apiIds"] = apiIDs
	}
	inspectLogic(design, report, focusedMachines, pageID != "", record)
	if defs, ok := design["groups"].([]any); ok {
		report["groups"] = defs
		stats := mcpObject{}
		for _, item := range defs {
			def := item.(mcpObject)
			id := str(def["id"])
			g := groups[id]
			n := len(g.options)
			stats[id] = mcpObject{"optionCount": n, "initialCount": g.initial}
			if pageID != "" && !focusedGroups[id] {
				continue
			}
			switch {
			case n == 0:
				record(designIssue{Code: "empty_group", GroupID: id, Message: "选择组没有选项，请绑定 option 图层"})
			case n < g.min:
				record(designIssue{Code: "insufficient_options", GroupID: id, Message: fmt.Sprintf("只有 %d 个不同选项，无法达到最少 %d 项的提交条件", n, g.min)})
			case def["requireChange"] == true && n == g.min && g.initial == n:
				record(designIssue{Code: "unchangeable_group", GroupID: id, Message: "所有选项均为必选且默认选中，无法满足更改后才能提交的条件"})
			}
		}
		report["groupStats"] = stats
	}
	add := func(code, id, layer, other, msg string) {
		if layerID != "" && layerID != layer && layerID != other {
			return
		}
		record(designIssue{Code: code, PageID: id, LayerID: layer, OtherLayerID: other, Message: msg})
	}
	for _, item := range pages {
		p := item.(mcpObject)
		id := str(p["id"])
		if pageID != "" && pageID != id {
			continue
		}
		elements := p["elements"].([]any)
		hidden, locked, animated := 0, 0, 0
		layerGroups := map[string][]string{}
		for _, el := range elements {
			layer := el.(mcpObject)
			if layer["hidden"] == true {
				hidden++
			}
			if layer["locked"] == true {
				locked++
			}
			if layer["animation"] != nil {
				animated++
			}
			if group := str(layer["groupId"]); pageID != "" && group != "" {
				layerGroups[group] = append(layerGroups[group], str(layer["id"]))
			}
		}
		if pageID != "" {
			report["layerGroups"] = layerGroups
		}
		list = append(list, mcpObject{
			"pageId": id, "name": p["name"], "device": p["device"], "reachable": reached[id], "targets": routes[id],
			"layerCount": len(elements), "hiddenLayerCount": hidden, "lockedLayerCount": locked, "animatedLayerCount": animated,
		})
		if len(elements) == hidden {
			add("empty_page", id, "", "", "该页没有可见内容")
		}
		if !reached[id] {
			add("unreachable", id, "", "", "从演示起点无法通过已声明的跳转到达该页")
		}
		if len(pages) > 1 && (len(routes[id]) == 0 || len(routes[id]) == 1 && routes[id][0] == id) {
			add("dead_end", id, "", "", "没有前往其他页面的跳转，请确认是否为流程终点")
		}
		width, height := int(p["width"].(float64)), int(p["height"].(float64))
		interactive := []designRect{}
		for i, el := range elements {
			layer := el.(mcpObject)
			lid := str(layer["id"])
			if layerID == lid {
				report["layer"] = layer
				report["index"] = i
			}
			visibility, _ := layer["visibleWhen"].(mcpObject)
			if value := str(visibility["value"]); value != "" && (layerID == "" || lid == layerID) {
				groupID := str(visibility["group"])
				if _, ok := groups[groupID].options[value]; !ok {
					record(designIssue{Code: "missing_visibility_option", PageID: id, LayerID: lid, GroupID: groupID,
						Message: fmt.Sprintf("显示条件引用的选项 %s 在该组中不存在", value)})
				}
			}
			x, y := int(layer["x"].(float64)), int(layer["y"].(float64))
			w, h := int(layer["w"].(float64)), int(layer["h"].(float64))
			if x+w > width || y+h > height {
				add("out_of_bounds", id, lid, "", fmt.Sprintf("超出画板右侧 %d px、底部 %d px，超出部分会裁切", max(0, x+w-width), max(0, y+h-height)))
			}
			link := str(layer["link"])
			behavior, _ := layer["behavior"].(mcpObject)
			effect, _ := layer["effect"].(mcpObject)
			set, _ := effect["set"].(mcpObject)
			request, _ := effect["request"].(mcpObject)
			if editor && request != nil {
				api := str(request["api"])
				declared, _ := request["params"].(mcpObject)
				if spec, ok := catalog[api]; !ok {
					add("unknown_connector", id, lid, "", fmt.Sprintf("当前项目没有配置接口 %s", api))
				} else if !matchesConnectorParams(declared, spec.Params) {
					add("connector_params", id, lid, "", fmt.Sprintf("接口 %s 的参数名必须与 design_schema 的清单完全一致", api))
				}
			}
			// A hidden layer still has inspectable metadata and bindings, but
			// never participates in the player's hit testing or navigation.
			if layer["hidden"] == true {
				continue
			}
			motion, _ := layer["animation"].(mcpObject)
			active := motion["trigger"] == "tap" || link != "" || behaviorAction(behavior["kind"]) || request != nil || effect["machine"] != nil || len(set) > 0
			if !active && layer["type"] == "hotspot" {
				add("inactive_hotspot", id, lid, "", "透明热区没有点击行为或跳转目标")
			}
			if !active && (layer["type"] != "input" || behavior != nil) {
				continue
			}
			if link == id {
				add("self_link", id, lid, "", "点击仍在当前页面，请确认预期")
			}
			r := designRect{lid, x, y, min(x+w, width), min(y+h, height), visibility, domain.visibility(str(effect["show"]))}
			if r.left >= r.right || r.top >= r.bottom {
				continue
			}
			if p["device"] != "web" && (r.right-x < 44 || r.bottom-y < 44) {
				add("small_target", id, lid, "", "可见触控区小于 44 × 44 px，请检查移动端易用性")
			}
			for _, other := range interactive {
				if r.overlaps(other) {
					add("overlap", id, lid, other.id, "两个交互区域重叠，当前图层在另一图层之上")
				}
			}
			interactive = append(interactive, r)
		}
	}
	if len(list) == 0 {
		return nil, errors.New("未找到此页面")
	}
	if layerID != "" && report["layer"] == nil {
		return nil, errors.New("未找到此图层")
	}
	report["pages"] = list
	report["issues"] = issues
	report["issueCount"] = count
	report["truncated"] = count > len(issues)
	return report, nil
}

type mcpImageInput struct {
	AssetID  string `json:"assetId,omitempty" jsonschema:"ID following /assets/ in a committed project image URL"`
	ImageRef string `json:"imageRef,omitempty" jsonschema:"Alternative to assetId: an opaque forma-image:page:layer reference from read_project or read_version"`
	Version  int    `json:"version,omitempty" jsonschema:"For imageRef only. Use the same version that supplied the reference."`
}

func mcpImage(ctx context.Context, _ *mcp.CallToolRequest, in mcpImageInput) (*mcp.CallToolResult, any, error) {
	c, ok := ctx.Value(mcpKey{}).(mcpCall)
	if !ok {
		return nil, nil, noSession
	}
	if (in.AssetID == "") == (in.ImageRef == "") {
		return nil, nil, errors.New("请只指定 assetId 或 imageRef 其中一个")
	}
	var img picture
	if in.AssetID != "" {
		if !idPattern.MatchString(in.AssetID) || in.Version != 0 {
			return nil, nil, errors.New("请输入不带路径的项目图片 ID，version 仅用于 imageRef")
		}
		if err := c.request(ctx, "GET", "/assets/"+in.AssetID, nil, &img); err != nil {
			return nil, nil, err
		}
	} else {
		d, err := c.saved(ctx, in.Version)
		if err != nil {
			return nil, nil, err
		}
		var design mcpObject
		if err := json.Unmarshal(d.Design, &design); err != nil {
			return nil, nil, err
		}
		src := maskMCPImages(design)[in.ImageRef]
		header, b64, ok := strings.Cut(src, ",")
		if !ok {
			return nil, nil, errors.New("指定版本中找不到该图片引用")
		}
		img.mime = strings.TrimSuffix(strings.TrimPrefix(header, "data:"), ";base64")
		img.data, err = base64.StdEncoding.DecodeString(b64)
		if err != nil {
			return nil, nil, errors.New("图片解码失败")
		}
	}
	if len(img.data) > 2<<20 || !oneOf(img.mime, "image/jpeg image/png image/webp") || http.DetectContentType(img.data) != img.mime {
		return nil, nil, errors.New("图片格式或大小不符合要求")
	}
	return &mcp.CallToolResult{Content: []mcp.Content{&mcp.ImageContent{MIMEType: img.mime, Data: img.data}}}, nil, nil
}
