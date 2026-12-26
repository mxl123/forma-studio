package main

import (
	"encoding/json"
	"strings"
	"testing"
)

// Both clients start with "# 产品". A sees a lost acknowledgement and
// B submits two changes against the same cursor. The wire response must
// match CodeMirror's view of the pending changes after the remote insert.
func TestLiveDisjointRebaseAndRecovery(t *testing.T) {
	f := newAPIFixture(t, false)
	a, b := f.register("并发甲"), f.register("并发乙")
	project := a.project("合写需求")
	a.expect("POST", project+"/members", obj{"name": "并发乙", "role": "editor"}, 200)
	path := project + "/live?rebase=disjoint"
	push := func(client string, rev int, changes ...string) obj {
		raw := make([]json.RawMessage, len(changes))
		for i, s := range changes {
			raw[i] = json.RawMessage(s)
		}
		return obj{"client": client, "since": rev, "updates": raw, "active": true, "anchor": 3, "head": 3}
	}
	first := push("product-a", 0, `[2,[0,"😀"],2]`)
	second := push("product-b", 0, `[2,[0,"新"],2]`, `[4,[1,"品类"]]`)
	a.expect("POST", path, first, 200)
	for range 2 {
		got := b.read("POST", path, second)
		if got["revision"] != float64(3) || len(got["updates"].([]any)) != 3 {
			t.Fatalf("lost acknowledgement: %v", got)
		}
		for i, want := range []string{`[2,[0,"😀"],2]`, `[4,[0,"新"],2]`, `[6,[1,"品类"]]`} {
			raw, err := json.Marshal(got["updates"].([]any)[i].(obj)["changes"])
			if err != nil || string(raw) != want {
				t.Fatal(i, string(raw), err)
			}
		}
	}
	if got := a.read("POST", path, first); got["revision"] != float64(3) {
		t.Fatal("duplicate after peer commit")
	}
	read := func() obj { return a.read("GET", project+"/live?client=product-a&active=1", nil) }
	if got := read(); got["document"] != "# 😀新产品类" || got["revision"] != float64(3) {
		t.Fatal(got)
	}
	// No server merge for overlap, a prior entry from the same client,
	// missing history, or a client which has not opted in.
	a.expect("POST", path, push("product-a", 3, `[6,[2,"说明"]]`), 200)
	overlap := push("product-b", 3, `[6,[2,"描述"]]`)
	if got := b.read("POST", path, overlap); got["revision"] != float64(4) {
		t.Fatal("overlap", got)
	}
	safe := push("product-b", 3, `[[0,"A"],8]`)
	if got := b.read("POST", project+"/live", safe); got["revision"] != float64(4) {
		t.Fatal("unexpected legacy merge", got)
	}
	if _, err := f.s.db.Exec("DELETE FROM live_edits WHERE project=? AND seq=4", strings.TrimPrefix(project, "/projects/")); err != nil {
		t.Fatal(err)
	}
	if got := b.read("POST", path, safe); got["document"] != "# 😀新产说明" || got["revision"] != float64(4) {
		t.Fatal("missing history", got)
	}
	a.expect("POST", project+"/members", obj{"name": "并发乙", "role": "viewer"}, 200)
	b.expect("POST", path, safe, 403)
}

func TestLiveBoundedRebase(t *testing.T) {
	prior := liveEdit{ClientID: "other", Changes: json.RawMessage(`[2,[0,"😀","中"],2]`)}
	history := liveReply{Revision: 1, Updates: []liveEdit{prior}}
	in := liveRequest{Updates: []json.RawMessage{json.RawMessage(`[[1,"a"],3]`)}, Anchor: 1, Head: 4}
	if !rebaseLiveBatch(&in, "mine", history) || string(in.Updates[0]) != `[[1,"a"],7]` || in.Anchor != 1 || in.Head != 8 {
		t.Fatal("mapped range", in)
	}
	for _, raw := range []string{`[1,[2],1]`, `[2,[1],1]`, `[1,[1],2]`, `[[0,"x"],4,[0,"y"]]`, `[3,[0,"x"]]`,
		`[[0,"x"],null]`, `[[0,null],4]`, `[[null,"x"],4]`, `[2,[0,"\r"],2]`, `[1,[9223372036854775807],3]`,
		`[[0,"` + strings.Repeat("a", 64<<10) + `"],4]`} {
		batch := liveRequest{Updates: []json.RawMessage{json.RawMessage(`[[1,"A"],3]`), json.RawMessage(raw)}}
		if rebaseLiveBatch(&batch, "mine", history) || string(batch.Updates[0]) != `[[1,"A"],3]` {
			t.Fatalf("partial or ambiguous merge, %d bytes", len(raw))
		}
	}
	for _, h := range []liveReply{
		{Revision: 1, Updates: []liveEdit{{ClientID: "mine", Changes: prior.Changes}}},
		{Revision: 1, Updates: []liveEdit{{ClientID: "version:2", Changes: prior.Changes}}},
		{Revision: 2, Updates: []liveEdit{prior}},
		{Revision: 65, Updates: make([]liveEdit, 65)},
	} {
		batch := liveRequest{Updates: []json.RawMessage{json.RawMessage(`[[1,"a"],3]`)}}
		if rebaseLiveBatch(&batch, "mine", h) {
			t.Fatal("unsafe history")
		}
	}
}

func TestLiveRebaseRejectsSplitSurrogate(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("表情作者")
	path := owner.project("表情") + "/live"
	owner.expect("POST", path, obj{"client": "first000", "since": 0, "updates": []any{json.RawMessage(`[[0,"😀"],4]`)}}, 200)
	owner.expect("POST", path, obj{"client": "second00", "since": 1, "updates": []any{json.RawMessage(`[6,[0,"X"]]`)}}, 200)
	owner.expect("POST", path+"?rebase=disjoint", obj{"client": "third000", "since": 1, "updates": []any{json.RawMessage(`[1,[0,"Y"],5]`)}}, 400)
	got := owner.read("GET", path+"?client=first000", nil)
	if got["revision"] != float64(2) || got["document"] != "😀# 产品X" {
		t.Fatal(got)
	}
}
