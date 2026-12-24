package main

import (
	"errors"
	"fmt"
)

// Count logical options across all pages. A value can have many layers and
// any of them can supply its initial selection. No demo state is persisted.
type choiceGroup struct {
	min, max int
	initial  int
	options  map[string]bool
}

type choiceGroups map[string]*choiceGroup

func parseGroups(root map[string]any) (choiceGroups, error) {
	raw, present := root["groups"]
	if !present {
		return nil, nil
	}
	list, ok := raw.([]any)
	if !ok || len(list) > 64 {
		return nil, errors.New("groups 应为最多 64 个选择组的数组")
	}
	groups := make(choiceGroups, len(list))
	for i, item := range list {
		g, _ := item.(map[string]any)
		id := str(g["id"])
		if !idPattern.MatchString(id) || groups[id] != nil || !validText(str(g["name"]), 60) {
			return nil, fmt.Errorf("第 %d 个选择组需要有效且唯一的 ID 和 1–60 字名称", i+1)
		}
		if !inRange(g["max"], 1, 100) || !inRange(g["min"], 0, g["max"].(float64)) {
			return nil, fmt.Errorf("选择组 %s 要求整数 0 ≤ min ≤ max，max 为 1–100", id)
		}
		for key, value := range g {
			valid := false
			switch key {
			case "id", "name", "min", "max":
				continue
			case "activeBg", "activeColor":
				valid = hexColor.MatchString(str(value))
			case "requireChange":
				_, valid = value.(bool)
			}
			if !valid {
				return nil, fmt.Errorf("选择组 %s 的 %.32s 属性无效", id, key)
			}
		}
		groups[id] = &choiceGroup{min: int(g["min"].(float64)), max: int(g["max"].(float64)), options: make(map[string]bool)}
	}
	return groups, nil
}

func behaviorAction(kind any) bool {
	return oneOf(kind, "option submit discard reset clear")
}

var oppositeConditions = map[string]string{
	"selected": "unselected", "unselected": "selected",
	"valid": "invalid", "invalid": "valid",
	"changed": "unchanged", "unchanged": "changed",
	"empty": "filled", "filled": "empty",
}

func (groups choiceGroups) validateVisibility(raw any) error {
	rule, _ := raw.(map[string]any)
	id := str(rule["group"])
	if groups[id] == nil {
		return fmt.Errorf("请在 groups 中声明所引用的选择组 %.64s", id)
	}
	condition := str(rule["condition"])
	if oppositeConditions[condition] == "" {
		return errors.New("未知的 condition")
	}
	if condition == "selected" || condition == "unselected" {
		if len(rule) != 3 || !idPattern.MatchString(str(rule["value"])) {
			return errors.New("选择条件只接受 group、condition 和有效的 value ID")
		}
	} else if len(rule) != 2 {
		return errors.New("该条件只接受 group 和 condition")
	}
	return nil
}

func (groups choiceGroups) bind(layerID string, raw any) error {
	b, _ := raw.(map[string]any)
	id := str(b["group"])
	g := groups[id]
	if g == nil {
		return fmt.Errorf("请在 groups 中声明所引用的选择组 %.64s", id)
	}
	if !behaviorAction(b["kind"]) && !oneOf(b["kind"], "count hint values saved") {
		return errors.New("未知的 kind")
	}
	value, initial := layerID, false
	for key, v := range b {
		switch key {
		case "kind", "group":
		case "value":
			if b["kind"] != "option" || !idPattern.MatchString(str(v)) {
				return errors.New("仅 option 可指定有效的 value ID")
			}
			value = str(v)
		case "initial":
			var ok bool
			if initial, ok = v.(bool); !ok || b["kind"] != "option" {
				return errors.New("仅 option 可指定布尔值 initial")
			}
		default:
			return fmt.Errorf("不支持 %.32s 属性", key)
		}
	}
	if b["kind"] == "option" {
		if initial && !g.options[value] {
			g.initial++
			if g.initial > g.max {
				return fmt.Errorf("选择组 %s 的默认选中数超过上限 %d", id, g.max)
			}
		}
		g.options[value] = g.options[value] || initial
	}
	return nil
}
