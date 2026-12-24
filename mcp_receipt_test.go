package main

import "testing"

func TestMCPCommentReceipt(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("评审负责人")
	path := owner.project("讨论回执")
	client := newMCPProbe(t, owner.token(path, "comment"))
	comment := obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "请补充说明。"}

	// Two indistinguishable posts can coexist. The first receipt must still
	// target the original thread after the second one was created.
	first := client.read("add_comment", comment)
	second := client.read("add_comment", comment)
	threads := owner.list(path + "/threads")
	if len(threads) != 2 || threads[0]["id"] == threads[1]["id"] {
		t.Fatalf("expected two distinct threads: %v", threads)
	}
	for i, receipt := range []obj{first, second} {
		if receipt["posted"] != true || receipt["threadId"] != threads[i]["id"] {
			t.Fatalf("unexpected receipt %v for thread %v", receipt, threads[i]["id"])
		}
	}
	reply := obj{"threadId": first["threadId"], "body": "请先看第一条。"}
	receipt := client.read("reply_comment", reply)
	if receipt["posted"] != true || receipt["threadId"] != first["threadId"] {
		t.Fatalf("unexpected reply receipt: %v", receipt)
	}

	other := newMCPProbe(t, owner.token(owner.project("另一个项目"), "comment"))
	other.fails("reply_comment", reply, "404")
	owner.read("POST", path+"/threads/"+first["threadId"].(string)+"/resolve", obj{"resolved": true})
	client.fails("reply_comment", reply, "409")
	threads = owner.list(path + "/threads")
	if len(threads[0]["messages"].([]any)) != 2 || len(threads[1]["messages"].([]any)) != 1 {
		t.Fatalf("reply routed to wrong thread: %v", threads)
	}
}

func TestMCPCommentReceiptRequiresCommit(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("事务检查")
	path := owner.project("回执原子性")
	client := newMCPProbe(t, owner.token(path, "comment"))
	comment := obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "核对生效日期。"}
	first := client.read("add_comment", comment)
	if _, err := f.s.db.Exec("CREATE TRIGGER fail_receipt BEFORE INSERT ON events BEGIN SELECT RAISE(ABORT,'audit failed'); END"); err != nil {
		t.Fatal(err)
	}
	client.fails("add_comment", comment, "500")
	client.fails("reply_comment", obj{"threadId": first["threadId"], "body": "日期已核对。"}, "500")
	threads := owner.list(path + "/threads")
	if len(threads) != 1 || len(threads[0]["messages"].([]any)) != 1 {
		t.Fatalf("failed post must roll back: %v", threads)
	}
}
