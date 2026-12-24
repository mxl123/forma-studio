package main

import (
	"fmt"
	"testing"
)

const (
	bookingOpen  = "booking == '可预约' || booking == '选时段' || booking == '提交中'"
	bookingDone  = "booking == '已预约' || booking == '待取消' || booking == '取消中'"
	bookingOther = "!(" + bookingOpen + ") && !(" + bookingDone + ")"
)

func TestMCPStateVisibility(t *testing.T) {
	states := []string{"选时段", "可预约", "提交中", "已预约", "待取消", "取消中", "失败"}
	rules := []obj{}
	for i, name := range states[1:] {
		rules = append(rules, obj{"from": states[i], "event": "下一步", "to": name})
	}
	machine := obj{"id": "booking", "name": "预约", "states": states, "initial": "选时段", "rules": rules}
	f := newAPIFixture(t, false)
	user := f.register("条件布局")
	editor := newMCPProbe(t, user.token(user.project("同一位置复用按钮"), "edit"))
	ops := []obj{}
	for i, condition := range []string{bookingOpen, bookingDone, bookingOther} {
		ops = append(ops, obj{"op": "create_layer", "pageId": "p1", "layerId": fmt.Sprint("item", i), "set": obj{
			"type": "button", "x": 10, "y": 30, "w": 120, "h": 48, "effect": obj{"show": condition, "machine": "booking", "event": "下一步"},
		}})
	}
	req := obj{"baseVersion": 1, "summary": "按预约状态显示按钮", "machines": []obj{machine}, "operations": ops, "dryRun": false}
	if report := editor.read("apply_design", req)["inspection"].(obj); report["issueCount"] != float64(0) {
		t.Fatal("disjoint layers should not flag overlaps", report["issues"])
	}
	if report := editor.read("inspect_design", obj{"pageId": "p1", "layerId": "item0"}); report["issueCount"] != float64(0) {
		t.Fatal("layer scope lost machine states")
	}
	// The two layers coincide only after leaving the initial state.
	report := editor.read("apply_design", obj{"baseVersion": 2, "summary": "真实重叠", "operations": []obj{
		{"op": "update_layer", "pageId": "p1", "layerId": "item2", "set": obj{"effect": obj{"show": "booking === '提交中'", "machine": "booking", "event": "下一步"}}},
	}})["inspection"].(obj)
	if report["issueCount"] != float64(1) || report["issues"].([]any)[0].(obj)["code"] != "overlap" {
		t.Fatal("potential overlap lost", report)
	}
}

func TestMCPVisibilityProofBoundaries(t *testing.T) {
	states := make([]any, 64)
	for i := range states {
		states[i] = fmt.Sprintf("s%d", i)
	}
	d := newStateDomain(obj{"machines": []any{obj{"id": "a", "states": states}, obj{"id": "b", "states": states}}})
	tests := []struct {
		x, y      string
		exclusive bool
	}{
		{"a=='s63'", "a != 's63'", true},
		{"a=='s63'", "'s63' === a", false},
		{"a=='s0' || a=='s1' && a=='s63'", "a=='s0'", false},
		{"a=='s0' || a=='s1' && a=='s63'", "a=='s1'", true},
		{"(a=='s63') == false", "'s63' === a", true},
		{"'s0'!==a", "!(a!='s0')", true},
		{"'s0'==\"s0\"", "a == 's1'", false},
		{"a == 's0'", "b != 's0'", false},
		{"a == 's0' && b == 's1'", "a != 's0'", false},
		{"a == 's0' || flag", "a != 's0'", false},
		{"a == trim('s0')", "a != 's0'", false},
		{"a == 's0' && 1 > 0", "a != 's0'", false},
		{"a == 's0' ? true : false", "a != 's0'", false},
		{"false", "", true}, {"", "a == 's1'", false},
	}
	for _, test := range tests {
		a, b := d.visibility(test.x), d.visibility(test.y)
		if a.excludes(b) != test.exclusive || b.excludes(a) != test.exclusive {
			t.Errorf("incorrect result for %q, %q: %+v %+v", test.x, test.y, a, b)
		}
	}
}
