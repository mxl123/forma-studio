package main

import (
	"errors"
	"fmt"
	"math"
	"regexp"
	"strings"
	"unicode/utf8"
)

var (
	symbolID            = regexp.MustCompile("^[A-Za-z_][A-Za-z0-9_]{0,39}$")
	machineTerm         = regexp.MustCompile("^[\\p{Han}a-zA-Z0-9_-]{1,40}$")
	connectorKeyPattern = regexp.MustCompile("^[A-Za-z_][A-Za-z0-9_-]{0,63}$")
	pathKey             = regexp.MustCompile("^([A-Za-z_][A-Za-z0-9_-]*|0|[1-9][0-9]{0,8})$")
)

func unsafeProperty(id string) bool {
	return id == "__proto__" || id == "constructor" || id == "prototype"
}

func validConnectorKey(id string) bool {
	return connectorKeyPattern.MatchString(id) && !unsafeProperty(id)
}

func validResponsePath(path string) bool {
	if len(path) == 0 || len(path) > 256 || strings.Count(path, ".") >= 16 {
		return false
	}
	for part := range strings.SplitSeq(path, ".") {
		if !pathKey.MatchString(part) || unsafeProperty(part) {
			return false
		}
	}
	return true
}

func designFields(m map[string]any, allowed string) error {
	if m == nil {
		return errors.New("需要对象")
	}
	for k := range m {
		if !oneOf(k, allowed) {
			return fmt.Errorf("不支持 %.48s 属性", k)
		}
	}
	return nil
}

// State IDs are readable as text but never writable through set or map.
type prototypeScope struct {
	symbols map[string]scalarType
	events  map[string]map[string]bool
}

func (s prototypeScope) variable(id string) scalarType {
	if s.events[id] != nil {
		return ""
	}
	return s.symbols[id]
}

func (s prototypeScope) declare(item map[string]any) (string, error) {
	id := str(item["id"])
	if !symbolID.MatchString(id) || unsafeProperty(id) || id == "true" || id == "false" || s.symbols[id] != "" {
		return "", errors.New("变量与状态机 ID 需唯一，限 1–40 位字母、数字和下划线，不能以数字开头或使用保留字")
	}
	if !validText(str(item["name"]), 60) {
		return "", errors.New("名称需要 1–60 字符")
	}
	return id, nil
}

func (s prototypeScope) addVariable(item map[string]any) error {
	if err := designFields(item, "id name initial"); err != nil {
		return err
	}
	id, err := s.declare(item)
	if err != nil {
		return err
	}
	switch val := item["initial"].(type) {
	case bool:
		s.symbols[id] = booleanType
	case string:
		if utf8.RuneCountInString(val) > 5000 {
			return errors.New("初始文本不能超过 5000 字符")
		}
		s.symbols[id] = stringType
	case float64:
		if math.Abs(val) > maxScalarNumber {
			return errors.New("初始数字超出安全范围")
		}
		s.symbols[id] = numberType
	default:
		return errors.New("initial 必须是字符串、数字或布尔值")
	}
	return nil
}

func parsePrototypeScope(root map[string]any) (prototypeScope, error) {
	scope := prototypeScope{symbols: map[string]scalarType{}, events: map[string]map[string]bool{}}
	vars, _ := root["variables"].([]any)
	machines, _ := root["machines"].([]any)
	if _, ok := root["variables"]; ok && (vars == nil || len(vars) > 128) {
		return scope, errors.New("variables 应为最多 128 个变量的数组")
	}
	if _, ok := root["machines"]; ok && (machines == nil || len(machines) > 32) {
		return scope, errors.New("machines 应为最多 32 个状态机的数组")
	}
	for i, v := range vars {
		item, _ := v.(map[string]any)
		if err := scope.addVariable(item); err != nil {
			return scope, fmt.Errorf("变量 %d 无效，%w", i+1, err)
		}
	}
	// Collect every machine before validating rules with forward references.
	for i, v := range machines {
		m, _ := v.(map[string]any)
		id, err := scope.declare(m)
		if err != nil {
			return scope, fmt.Errorf("状态机 %d 无效，%w", i+1, err)
		}
		scope.symbols[id] = stringType
		scope.events[id] = map[string]bool{}
	}
	for _, v := range machines {
		m := v.(map[string]any)
		if err := scope.rules(m); err != nil {
			return scope, fmt.Errorf("状态机 %s 无效，%w", m["id"], err)
		}
	}
	return scope, nil
}

func (s prototypeScope) rules(m map[string]any) error {
	if err := designFields(m, "id name states initial rules"); err != nil {
		return err
	}
	states, _ := m["states"].([]any)
	rules, _ := m["rules"].([]any)
	if len(states) < 1 || len(states) > 64 || rules == nil || len(rules) > 256 {
		return errors.New("需要 1–64 个 states 和 0–256 条 rules")
	}
	known := map[string]bool{}
	for i, raw := range states {
		name := str(raw)
		if !machineTerm.MatchString(name) || known[name] {
			return fmt.Errorf("第 %d 个状态无效或重复", i+1)
		}
		known[name] = true
	}
	if !known[str(m["initial"])] {
		return errors.New("initial 应为已声明的状态")
	}
	for i, raw := range rules {
		rule, _ := raw.(map[string]any)
		if err := designFields(rule, "from event to guard set"); err != nil {
			return fmt.Errorf("规则 %d 的 %w", i+1, err)
		}
		event := str(rule["event"])
		if !known[str(rule["from"])] || !known[str(rule["to"])] || !machineTerm.MatchString(event) {
			return fmt.Errorf("请检查规则 %d 的来源状态、目标状态和事件名", i+1)
		}
		s.events[str(m["id"])][event] = true
		if g, present := rule["guard"]; present {
			if err := checkExpression(g, booleanType, s.symbols); err != nil {
				return fmt.Errorf("规则 %d 的 guard 无效，%w", i+1, err)
			}
		}
		if err := s.assignments(rule, "set"); err != nil {
			return fmt.Errorf("规则 %d 的 %w", i+1, err)
		}
	}
	return nil
}

// The write targets of set and map must be existing variables. Only params
// uses connector parameter names. No JSON path is evaluated as an expression.
func (s prototypeScope) assignments(m map[string]any, key string) error {
	raw, present := m[key]
	if !present {
		return nil
	}
	pairs, _ := raw.(map[string]any)
	if pairs == nil || len(pairs) > 32 {
		return fmt.Errorf("%s 应为最多 32 项的对象", key)
	}
	for id, value := range pairs {
		var expected scalarType
		if key == "params" {
			if !validConnectorKey(id) {
				return fmt.Errorf("无效的请求参数名 %.64s", id)
			}
		} else {
			expected = s.variable(id)
			if expected == "" {
				return fmt.Errorf("%s 引用了未声明或不可写的变量 %.40s", key, id)
			}
		}
		if key == "map" {
			if !validResponsePath(str(value)) {
				return fmt.Errorf("map.%s 需要有效的 JSON 字段路径", id)
			}
		} else if err := checkExpression(value, expected, s.symbols); err != nil {
			return fmt.Errorf("%s.%s 无效，%w", key, id, err)
		}
	}
	return nil
}

func (s prototypeScope) request(raw any, machine string) error {
	req, _ := raw.(map[string]any)
	if err := designFields(req, "api params map success failure error"); err != nil {
		return err
	}
	if !validConnectorKey(str(req["api"])) {
		return errors.New("请用已配置的接口 ID 指定 api")
	}
	for _, key := range []string{"params", "map"} {
		if err := s.assignments(req, key); err != nil {
			return err
		}
	}
	if raw, ok := req["error"]; ok {
		id := str(raw)
		mapping, _ := req["map"].(map[string]any)
		if _, mapped := mapping[id]; mapped || s.variable(id) != stringType {
			return errors.New("error 需要独立于 map 的字符串变量")
		}
	}
	for _, key := range []string{"success", "failure"} {
		if event, present := req[key]; present && !s.events[machine][str(event)] {
			return fmt.Errorf("%s 必须引用当前状态机的已有事件", key)
		}
	}
	return nil
}

func (s prototypeScope) effect(layer map[string]any) error {
	e, _ := layer["effect"].(map[string]any)
	if err := designFields(e, "bind show enable text set machine event request transition"); err != nil {
		return err
	}
	if len(e) == 0 {
		return errors.New("请设置至少一项交互")
	}
	machine, hasMachine := e["machine"]
	event, hasEvent := e["event"]
	if hasMachine != hasEvent || hasMachine && !s.events[str(machine)][str(event)] {
		return errors.New("machine 和 event 需同时指定，并引用已有的状态机及事件")
	}
	if raw, present := e["bind"]; present {
		t := s.variable(str(raw))
		if layer["type"] != "input" || t != stringType && t != numberType {
			return errors.New("bind 只允许输入框绑定字符串或数值变量")
		}
		if e["set"] != nil || e["request"] != nil || hasMachine || str(layer["link"]) != "" || layer["behavior"] != nil {
			return errors.New("绑定输入框不能同时设置点击交互，请另设操作按钮")
		}
	}
	for _, key := range []string{"show", "enable", "text"} {
		if val, ok := e[key]; ok {
			expected := booleanType
			if key == "text" {
				expected = ""
			}
			if err := checkExpression(val, expected, s.symbols); err != nil {
				return fmt.Errorf("%s 无效，%w", key, err)
			}
		}
	}
	if err := s.assignments(e, "set"); err != nil {
		return err
	}
	if req, ok := e["request"]; ok {
		if err := s.request(req, str(machine)); err != nil {
			return fmt.Errorf("request 无效，%w", err)
		}
	}
	if raw, present := e["transition"]; present {
		motion, _ := raw.(map[string]any)
		if len(motion) != 2 || !oneOf(motion["kind"], "fade left right up down scale") || !inRange(motion["duration"], 80, 1200) {
			return errors.New("transition 需指定转场类型及 80–1200 毫秒整数时长")
		}
	}
	return nil
}
