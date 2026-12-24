package main

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMCPReviewStatus(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, dev := f.register("产品方"), f.register("评审成员")
	path := owner.project("学科选择")
	other := newMCPProbe(t, owner.token(owner.project("其他项目"), "read"))
	id := dev.read("GET", "/me", nil)["id"].(string)
	owner.expect("POST", path+"/members", obj{"name": "评审成员", "role": "viewer"}, 200)
	task := assignTo(owner, path, 1, id, "dev")
	token := dev.token(path, "read")
	reader := newMCPProbe(t, token)
	token.expect("GET", path+"/reviews", nil, 403)
	token.expect("POST", path+"/reviews/"+task+"/decision", obj{"baseVersion": 1, "decision": "accepted"}, 403)
	changeStatus(owner, path, 1, "review", 200)
	owner.expect("POST", path+"/threads", obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "仅讨论可见"}, 200)
	dev.expect("POST", path+"/reviews/"+task+"/decision", obj{"baseVersion": 1, "decision": "changes", "reason": "只应在评审页显示"}, 200)
	summary := reader.read("review_status", obj{})
	raw, _ := json.Marshal(summary)
	for _, secret := range []string{"评审成员", "只应在评审页显示", task, id, "仅讨论可见"} {
		if strings.Contains(string(raw), secret) {
			t.Fatalf("sensitive information in summary: %s", raw)
		}
	}
	if summary["status"] != "review" || summary["round"] != float64(1) || summary["unresolvedThreads"] != float64(1) {
		t.Fatal(summary)
	}
	item := summary["reviews"].([]any)[0].(obj)
	if item["role"] != "dev" || item["state"] != "changes" || item["mine"] != true || item["count"] != float64(1) {
		t.Fatal(item)
	}
	fromOther := other.read("review_status", obj{})
	if len(fromOther["reviews"].([]any)) != 0 || fromOther["unresolvedThreads"] != float64(0) {
		t.Fatal(fromOther)
	}
	owner.expect("PUT", path, apiChange(1), 200)
	next := reader.read("review_status", obj{})
	if next["version"] != float64(2) || next["status"] != "draft" || next["unresolvedThreads"] != float64(1) || next["reviews"].([]any)[0].(obj)["state"] != "pending" {
		t.Fatal(next)
	}
	owner.expect("DELETE", path+"/members/"+id, nil, 200)
	if _, msg := reader.invoke("review_status", obj{}); msg == "" {
		t.Fatal("removed reviewer retained access")
	}
}

func TestMCPReviewStatusAggregatesAndResets(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, alice, bob := f.register("负责人"), f.register("研发甲"), f.register("研发乙")
	path := owner.project("分组评审")
	for _, name := range []string{"研发甲", "研发乙"} {
		owner.expect("POST", path+"/members", obj{"name": name, "role": "commenter"}, 200)
	}
	a := alice.read("GET", "/me", nil)["id"].(string)
	b := bob.read("GET", "/me", nil)["id"].(string)
	assigned := assignTo(owner, path, 1, a, "dev")
	assignTo(owner, path, 1, b, "dev")
	assignTo(owner, path, 1, b, "qa")
	author := newMCPProbe(t, owner.token(path, "edit"))
	reviewer := newMCPProbe(t, alice.token(path, "comment"))
	reviewer.fails("review_status", obj{"projectId": "other"}, "")
	receipt := reviewer.read("add_comment", obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "核对日期"})
	owner.read("POST", path+"/threads/"+receipt["threadId"].(string)+"/resolve", obj{"resolved": true})
	changeStatus(owner, path, 1, "review", 200)
	alice.expect("POST", path+"/reviews/"+assigned+"/decision", obj{"baseVersion": 1, "decision": "accepted"}, 200)
	split := reviewer.read("review_status", obj{})
	groups := split["reviews"].([]any)
	if len(groups) != 3 || groups[0].(obj)["state"] != "accepted" || groups[0].(obj)["mine"] != true ||
		groups[1].(obj)["state"] != "pending" || groups[1].(obj)["mine"] != false || groups[2].(obj)["role"] != "qa" {
		t.Fatal(split)
	}
	changeStatus(owner, path, 1, "draft", 200)
	reset := reviewer.read("review_status", obj{})
	groups = reset["reviews"].([]any)
	if reset["round"] != float64(2) || reset["unresolvedThreads"] != float64(0) || len(groups) != 2 ||
		groups[0].(obj)["count"] != float64(2) || groups[0].(obj)["mine"] != true || groups[1].(obj)["mine"] != false {
		t.Fatal(reset)
	}
	if got := author.read("review_status", obj{}); got["reviews"].([]any)[0].(obj)["mine"] != false {
		t.Fatal(got)
	}
}
