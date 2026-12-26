package main

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	idPattern = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")
	hexColor  = regexp.MustCompile("^#[a-fA-F0-9]{6}([a-fA-F0-9]{2})?$")
	imagePath = regexp.MustCompile("^/images/(alps|coast|dock|kyoto)\\.webp$")
)

func str(v any) string { s, _ := v.(string); return s }
func inRange(v any, min, max float64) bool {
	n, ok := v.(float64)
	return ok && n >= min && n <= max && n == math.Trunc(n)
}
func oneOf(v any, options string) bool {
	s := str(v)
	return s != "" && !strings.Contains(s, " ") && strings.Contains(" "+options+" ", " "+s+" ")
}

func validImage(src string) bool {
	if imagePath.MatchString(src) || projectImage.MatchString(src) {
		return true
	}
	header, payload, ok := strings.Cut(src, ",")
	if !ok || !oneOf(header, "data:image/jpeg;base64 data:image/png;base64 data:image/webp;base64") || len(payload) > 600000 {
		return false
	}
	b, err := base64.StdEncoding.DecodeString(payload)
	if err != nil || len(b) > 400*1024 {
		return false
	}
	_, _, ok = rasterHeader(b, header)
	return ok
}

// Check exact JSON keys (including case) so browsers and the API interpret
// the same object. Only declarative styles and local raster assets are allowed.
func validateDesign(raw json.RawMessage) error {
	return validateDesignAt(raw, math.MaxInt32)
}

func validateDesignAt(raw json.RawMessage, baseVersion int) error {
	var root map[string]any
	if len(raw) > 6<<20 || json.Unmarshal(raw, &root) != nil {
		return errors.New("请检查原型格式，文件不能超过 6 MiB")
	}
	for key := range root {
		if key == "guide" {
			if !validDesignGuide(root[key], baseVersion) {
				return errors.New("请检查设计稿来源、原型版本或 Figma 文件标识")
			}
		} else if key != "pages" && key != "groups" && key != "variables" && key != "machines" {
			return fmt.Errorf("原型不支持 %.32s 属性", key)
		}
	}
	groups, err := parseGroups(root)
	if err != nil {
		return err
	}
	scope, err := parsePrototypeScope(root)
	if err != nil {
		return err
	}
	pages, _ := root["pages"].([]any)
	if len(pages) < 1 || len(pages) > 50 {
		return errors.New("原型应包含 1 至 50 个页面")
	}
	ids := map[string]bool{}
	for _, item := range pages {
		p, _ := item.(map[string]any)
		id := str(p["id"])
		if !idPattern.MatchString(id) || ids[id] {
			return errors.New("请检查原型页面 ID 是否有效且唯一")
		}
		ids[id] = true
	}
	for i, item := range pages {
		p := item.(map[string]any)
		els, _ := p["elements"].([]any)
		if len(p) != 6 || els == nil || len(els) > 300 || !validText(str(p["name"]), 80) || !oneOf(p["device"], "app h5 web") || !inRange(p["width"], 240, 3000) || !inRange(p["height"], 240, 3000) {
			return fmt.Errorf("请检查第 %d 页名称、设备、尺寸和组件数量", i+1)
		}
		used := map[string]bool{}
		for j, el := range els {
			e, _ := el.(map[string]any)
			id := str(e["id"])
			if !idPattern.MatchString(id) || used[id] || !oneOf(e["type"], "text button rect icon image input hotspot") || !inRange(e["x"], 0, 3000) || !inRange(e["y"], 0, 3000) || !inRange(e["w"], 1, 3000) || !inRange(e["h"], 1, 3000) {
				return fmt.Errorf("请检查第 %d 页组件 %d 的 ID、类型和尺寸", i+1, j+1)
			}
			used[id] = true
			for key, v := range e {
				ok := false
				switch key {
				case "id", "type", "x", "y", "w", "h":
					continue
				case "name":
					ok = validText(str(v), 80)
				case "groupId":
					ok = idPattern.MatchString(str(v))
				case "color", "bg":
					ok = hexColor.MatchString(str(v))
				case "text":
					s, isStr := v.(string)
					ok = isStr && utf8.RuneCountInString(s) <= 5000
				case "size":
					ok = inRange(v, 8, 120)
				case "weight":
					ok = inRange(v, 100, 900)
				case "radius":
					ok = inRange(v, 0, 1500)
				case "align":
					ok = oneOf(v, "left center right")
				case "shade", "locked", "hidden":
					_, ok = v.(bool)
				case "link":
					ok = ids[str(v)] || v == ""
				case "animation":
					ok = validLayerAnimation(v, str(e["type"]))
				case "behavior":
					if err := groups.bind(id, v); err != nil {
						return fmt.Errorf("%s/%s 的 behavior 无效，%w", p["id"], id, err)
					}
					continue
				case "visibleWhen":
					if err := groups.validateVisibility(v); err != nil {
						return fmt.Errorf("%s/%s 的 visibleWhen 无效，%w", p["id"], id, err)
					}
					continue
				case "effect":
					if err := scope.effect(e); err != nil {
						return fmt.Errorf("%s/%s 的 effect 无效，%w", p["id"], id, err)
					}
					continue
				case "src":
					ok = validImage(str(v))
				case "icon":
					ok = oneOf(v, "House Compass Search Map MapPin Heart Bookmark User CircleUser Clock Calendar CalendarDays Sun Cloud Camera Image Star Plane Coffee ShoppingBag ShoppingCart Gift Bike Car Building2 Globe Bell Mail MessageCircle Settings Menu ChevronLeft ChevronRight ArrowLeft ArrowRight ArrowUpRight X Plus Check Share SquarePen Ellipsis Sparkles Eye Lock Play")
				}
				if !ok {
					return fmt.Errorf("第 %d 页组件 %d 的 %.32s 属性无效", i+1, j+1, key)
				}
			}
		}
	}
	return nil
}
