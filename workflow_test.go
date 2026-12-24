package main

import (
	"encoding/json"
	"strings"
	"sync"
	"testing"
)

func readReviews(c apiClient, path string) reviewBoard {
	c.t.Helper()
	var b reviewBoard
	if err := json.Unmarshal(c.expect("GET", path+"/reviews", nil, 200).Body.Bytes(), &b); err != nil {
		c.t.Fatal(err)
	}
	return b
}
func changeStatus(c apiClient, path string, version int, status string, code int) {
	c.t.Helper()
	c.expect("POST", path+"/status", obj{"baseVersion": version, "status": status}, code)
}
func assignTo(c apiClient, path string, version int, userID, role string) string {
	c.t.Helper()
	return c.read("POST", path+"/reviews", obj{"baseVersion": version, "userId": userID, "role": role})["id"].(string)
}
func requireHistory(t *testing.T, b reviewBoard, reason string) {
	t.Helper()
	for _, e := range b.History {
		if e.Reason == reason {
			return
		}
	}
	t.Fatalf("missing review history %q", reason)
}

func TestWorkflowApprovalIsolationAndCarryForward(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, dev, qa, guest := f.register("产品经理"), f.register("客户端开发"), f.register("质量工程师"), f.register("外部人员")
	p := owner.project("旅行计划")
	other := owner.project("其他产品")
	devID := dev.read("GET", "/me", nil)["id"].(string)
	qaID := qa.read("GET", "/me", nil)["id"].(string)
	ownerID := owner.read("GET", "/me", nil)["id"].(string)
	owner.expect("POST", p+"/members", obj{"name": "客户端开发", "role": "viewer"}, 200)
	owner.expect("POST", p+"/members", obj{"name": "质量工程师", "role": "editor"}, 200)
	guest.expect("GET", p+"/reviews", nil, 404)
	guest.expect("POST", p+"/reviews", obj{}, 404)
	owner.expect("POST", p+"/reviews", obj{"baseVersion": 1, "role": "dev", "userId": ownerID}, 400)
	owner.expect("POST", other+"/reviews", obj{"baseVersion": 1, "role": "dev", "userId": devID}, 404)
	owner.expect("POST", p+"/reviews", obj{"baseVersion": 1, "role": "owner", "userId": devID}, 400)
	qa.expect("POST", p+"/reviews", obj{"baseVersion": 1, "role": "dev", "userId": devID}, 403)
	devTask := assignTo(owner, p, 1, devID, "dev")
	qaTask := assignTo(owner, p, 1, qaID, "qa")
	owner.expect("POST", p+"/reviews", obj{"baseVersion": 1, "role": "qa", "userId": qaID}, 409)
	if len(dev.list("/reviews/inbox")) != 0 {
		t.Fatal("draft should not be actionable")
	}
	dev.expect("PUT", p, apiChange(1), 403)
	dev.expect("POST", p+"/threads", obj{}, 403)
	devAction := p + "/reviews/" + devTask + "/decision"
	qaAction := p + "/reviews/" + qaTask + "/decision"
	approved := obj{"baseVersion": 1, "decision": "accepted"}
	dev.expect("POST", devAction, approved, 409)
	changeStatus(qa, p, 1, "review", 200)
	if tasks := dev.list("/reviews/inbox"); len(tasks) != 1 || tasks[0]["id"] != devTask || tasks[0]["state"] != "pending" {
		t.Fatal(tasks)
	}
	if len(guest.list("/reviews/inbox")) != 0 {
		t.Fatal("outsider saw reviews")
	}
	guest.expect("POST", devAction, approved, 404)
	qa.expect("POST", devAction, approved, 403)
	owner.expect("POST", devAction, approved, 403)
	token := qa.token(p, "edit")
	token.expect("POST", qaAction, approved, 403)
	token.expect("GET", "/reviews/inbox", nil, 403)
	changeStatus(owner, p, 1, "approved", 409)
	qa.expect("POST", qaAction, obj{"baseVersion": 1, "decision": "changes", "reason": "  "}, 400)
	qa.expect("POST", qaAction, obj{"baseVersion": 1, "decision": "accepted", "reason": strings.Repeat("字", 2001)}, 400)
	qa.expect("POST", qaAction, obj{"baseVersion": 1, "decision": "pass"}, 400)
	qa.expect("POST", qaAction, obj{"baseVersion": 1, "decision": "changes", "reason": "缺少离线状态"}, 200)
	qa.expect("POST", qaAction, approved, 409)
	var wg sync.WaitGroup
	results := make(chan int, 2)
	for range 2 {
		wg.Add(1)
		go func() { defer wg.Done(); results <- dev.send("POST", devAction, approved).Code }()
	}
	wg.Wait()
	close(results)
	codes := map[int]int{}
	for code := range results {
		codes[code]++
	}
	if codes[200] != 1 || codes[409] != 1 {
		t.Fatal("duplicate review requests must serialize", codes)
	}
	changeStatus(owner, p, 1, "approved", 409)
	if tasks := owner.list("/reviews/inbox"); len(tasks) != 1 || tasks[0]["state"] != "changes" {
		t.Fatal(tasks)
	}
	if len(dev.list("/reviews/inbox")) != 0 {
		t.Fatal("accepted task still pending")
	}
	// An edit-capable MCP client must not be able to bypass the review gate by saving.
	token.expect("PUT", p, apiChange(1), 200)
	b := readReviews(dev, p)
	if b.Version != 2 || b.Status != "draft" || len(b.Tasks) != 2 || !b.Tasks[0].Mine || b.Tasks[1].Mine {
		t.Fatalf("invalid board %+v", b)
	}
	for _, task := range b.Tasks {
		if task.ID == devTask || task.ID == qaTask || task.State != "pending" || task.Reason != "" {
			t.Fatal(task)
		}
	}
	requireHistory(t, b, "缺少离线状态")
	if !b.History[0].AI {
		t.Fatal("missing AI attribution on assignment carry-over")
	}
	changeStatus(owner, p, 2, "review", 200)
	dev.expect("POST", devAction, approved, 409)
	approved["baseVersion"] = 2
	dev.expect("POST", devAction, approved, 409)
	changeStatus(owner, p, 2, "approved", 409)
	dev.expect("POST", p+"/reviews/"+b.Tasks[0].ID+"/decision", approved, 200)
	changeStatus(owner, p, 2, "approved", 409)
	qa.expect("POST", p+"/reviews/"+b.Tasks[1].ID+"/decision", approved, 200)
	changeStatus(qa, p, 2, "approved", 403)
	changeStatus(owner, p, 2, "approved", 200)
	owner.expect("POST", p+"/reviews", obj{"baseVersion": 2, "role": "design", "userId": qaID}, 409)
	owner.expect("POST", p+"/reviews/"+b.Tasks[1].ID+"/manage", obj{"baseVersion": 2, "action": "remove", "reason": "确认后移除"}, 409)
	owner.expect("DELETE", p+"/members/"+devID, nil, 200)
	if readReviews(owner, p).Tasks[0].State != "accepted" {
		t.Fatal("retroactive change to delivered version")
	}
	owner.expect("PUT", p, apiChange(2), 200)
	if readReviews(owner, p).Tasks[0].State != "stale" {
		t.Fatal("missing reviewer dropped on new version")
	}
}

func TestWorkflowReopenAndRemovedMember(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, first, second := f.register("产品负责人"), f.register("设计一"), f.register("设计二")
	p := owner.project("审核任务")
	a := first.read("GET", "/me", nil)["id"].(string)
	b := second.read("GET", "/me", nil)["id"].(string)
	invite := func(name string) { owner.expect("POST", p+"/members", obj{"name": name, "role": "commenter"}, 200) }
	invite("设计一")
	invite("设计二")
	changeStatus(owner, p, 1, "review", 200)
	initial := assignTo(owner, p, 1, a, "design")
	path := func(id string) string { return p + "/reviews/" + id }
	accept := obj{"baseVersion": 1, "decision": "accepted", "reason": "设计检查已通过"}
	first.expect("POST", path(initial)+"/decision", accept, 200)
	changeStatus(owner, p, 1, "draft", 200)
	changeStatus(owner, p, 1, "review", 200)
	first.expect("POST", path(initial)+"/decision", accept, 409)
	current := readReviews(owner, p)
	if current.Round != 2 || current.Tasks[0].State != "pending" || current.Tasks[0].ID == initial {
		t.Fatal(current)
	}
	requireHistory(t, current, "设计检查已通过")
	id := current.Tasks[0].ID
	first.expect("POST", path(id)+"/decision", accept, 200)
	owner.expect("DELETE", p+"/members/"+a, nil, 200)
	first.expect("GET", p+"/reviews", nil, 404)
	if len(first.list("/reviews/inbox")) != 0 {
		t.Fatal("former member retained task access")
	}
	if items := owner.list("/reviews/inbox"); len(items) != 1 || items[0]["state"] != "stale" {
		t.Fatal(items)
	}
	changeStatus(owner, p, 1, "approved", 409)
	invite("设计一")
	first.expect("POST", path(id)+"/decision", accept, 409)
	changeStatus(owner, p, 1, "approved", 409)
	reassign := obj{"baseVersion": 1, "action": "reassign", "userId": b, "reason": "轮岗"}
	second.expect("POST", path(id)+"/manage", reassign, 403)
	owner.expect("POST", path(id)+"/manage", obj{"baseVersion": 1, "action": "remove"}, 400)
	next := owner.read("POST", path(id)+"/manage", reassign)["id"].(string)
	owner.expect("POST", path(id)+"/manage", reassign, 409)
	first.expect("POST", path(next)+"/decision", accept, 403)
	second.expect("POST", path(next)+"/decision", obj{"baseVersion": 1, "decision": "changes", "reason": "版式需要调整"}, 200)
	changeStatus(owner, p, 1, "approved", 409)
	owner.expect("POST", path(next)+"/manage", obj{"baseVersion": 1, "action": "remove", "reason": "换至线下评审"}, 200)
	after := readReviews(owner, p)
	if len(after.Tasks) != 0 {
		t.Fatal(after.Tasks)
	}
	for _, r := range []string{"版式需要调整", "设计检查已通过", "换至线下评审", "轮岗"} {
		requireHistory(t, after, r)
	}
	changeStatus(owner, p, 1, "approved", 200)
}

func TestWorkflowJournalPagination(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("项目主理人")
	p := owner.project("记录")
	owner.expect("GET", p+"/reviews?before=-1", nil, 400)
	for range 16 {
		changeStatus(owner, p, 1, "review", 200)
		changeStatus(owner, p, 1, "draft", 200)
	}
	one := readReviews(owner, p)
	if !one.More || len(one.History) != 30 {
		t.Fatal("first journal page")
	}
	var two reviewBoard
	if err := json.Unmarshal(owner.expect("GET", p+"/reviews?before="+one.History[29].ID, nil, 200).Body.Bytes(), &two); err != nil {
		t.Fatal(err)
	}
	if two.More || len(two.History) != 2 || two.History[1].Round != 1 || one.History[29].ID == two.History[0].ID {
		t.Fatal("journal cursor mismatch")
	}
}

func TestWorkflowDoesNotSignAnUncommittedDraft(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, dev := f.register("客户端产品"), f.register("设计评审")
	p := owner.project("需求验收")
	uid := dev.read("GET", "/me", nil)["id"].(string)
	owner.expect("POST", p+"/members", obj{"name": "设计评审", "role": "viewer"}, 200)
	id := assignTo(owner, p, 1, uid, "design")
	changeStatus(owner, p, 1, "review", 200)
	decision := p + "/reviews/" + id + "/decision"
	accept := obj{"baseVersion": 1, "decision": "accepted"}
	pending := testDesign()
	pending["pages"].([]obj)[0]["name"] = "已修改"
	owner.expect("POST", p+"/canvas", obj{"baseVersion": 1, "revision": 0, "design": pending}, 200)
	dev.expect("POST", decision, accept, 409)
	if readReviews(dev, p).Tasks[0].State != "pending" {
		t.Fatal("signature recorded despite a pending working copy")
	}
	owner.expect("POST", p+"/canvas", obj{"baseVersion": 1, "revision": 1, "design": testDesign()}, 200)
	dev.expect("POST", decision, accept, 200)
}
