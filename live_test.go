package main

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestLiveChangeSetValidation(t *testing.T) {
	const base = "A😀中文"
	for _, raw := range []string{"[2,[1],2]", "[6]", "[1,2]", "[null]", "[[0,3],5]", "[[-1],5]", "[[],5]", `[[0,"\n"],5]`, `[[0,"\u0000"],5]`, "[5.3]", "[1,0,4]", "[5,[1]]", "true"} {
		if _, err := applyLive(base, []byte(raw)); err == nil {
			t.Fatalf("accepted malformed operation: %s", raw)
		}
	}
	if got, err := applyLive(base, []byte(`[1,[2,"前","后"],2]`)); err != nil || got != "A前\n后中文" {
		t.Fatalf("wrong UTF-16 mapping %q %v", got, err)
	}
	if _, err := applyLive(strings.Repeat("x", maxLiveDoc), []byte(`[524288,[0,"x"]]`)); err == nil {
		t.Fatal("unbounded result")
	}
	for _, test := range [][2]string{{"", "a\nb"}, {"中😀文", "中🚴文"}, {"a\n\nb", "a\nb"}, {"A😀中文", ""}, {"xx&<", "<x>"}} {
		raw, err := liveReplacement(test[0], test[1])
		if err != nil {
			t.Fatal(err)
		}
		if got, err := applyLive(test[0], raw); err != nil || got != test[1] {
			t.Fatalf("round trip %v: %s %q %v", test, raw, got, err)
		}
	}
}

func TestLivePermissionsCheckpointAndReconnect(t *testing.T) {
	f := newAPIFixture(t, false)
	a, b := f.register("产品"), f.register("研发")
	path := a.project("协作")
	endpoint := path + "/live"
	get := func(c apiClient, id string) obj {
		return c.read("GET", endpoint+"?client="+id+"&active=1&anchor=1&head=3", nil)
	}
	grant := func(role string) { a.expect("POST", path+"/members", obj{"name": "研发", "role": role}, 200) }
	b.expect("GET", endpoint, nil, 404)
	grant("commenter")
	b.expect("GET", endpoint, nil, 403)
	b.expect("POST", endpoint, obj{}, 403)
	grant("editor")
	mcp := a.token(path, "edit")
	mcp.expect("GET", endpoint, nil, 403)
	mcp.expect("POST", endpoint, obj{}, 403)
	if initial := get(a, "product-1"); initial["revision"] != 0.0 || initial["document"] != "# 产品" {
		t.Fatalf("bad initial %v", initial)
	}
	if peers := get(b, "engineer-1")["peers"].([]any); len(peers) != 1 || peers[0].(obj)["name"] != "产品" {
		t.Fatalf("bad peer presence %v", peers)
	}
	push := obj{"client": "product-1", "since": 0, "updates": []any{json.RawMessage(`[2,[0,"🖋"],2]`)}}
	first := a.read("POST", endpoint, push)
	if first["revision"] != 1.0 {
		t.Fatal(first)
	}
	// Retry after a lost acknowledgement, then a second stale submission.
	if got := a.read("POST", endpoint, push); got["revision"] != 1.0 {
		t.Fatal("duplicate operation", got)
	}
	stale := obj{"client": "engineer-1", "since": 0, "updates": []any{json.RawMessage(`[2,[0,"新"],2]`)}}
	if got := b.read("POST", endpoint, stale); got["revision"] != 1.0 || len(got["updates"].([]any)) != 1 {
		t.Fatal("stale change not rejected", got)
	}
	// The CodeMirror peer rebases after receiving an intervening insert.
	stale["since"] = 1
	stale["updates"] = []any{json.RawMessage(`[4,[0,"新"],2]`)}
	b.expect("POST", endpoint, stale, 200)
	if doc := get(a, "product-1")["document"]; doc != "# 🖋新产品" {
		t.Fatal("concurrent edits lost", doc)
	}
	if d := a.read("GET", path, nil); d["document"] != "# 产品" || d["version"] != 1.0 {
		t.Fatal("draft leaked", d)
	}
	if d := mcp.read("GET", path, nil); d["document"] != "# 产品" {
		t.Fatal("draft leaked via MCP")
	}
	a.expect("POST", path+"/status", obj{"baseVersion": 1, "status": "review"}, 409)
	edit := apiChange(1)
	mcp.expect("PUT", path, edit, 409)
	edit["document"] = "# 🖋新产品"
	mcp.expect("PUT", path, edit, 409)
	a.expect("PUT", path, edit, 409)
	edit["liveRevision"] = 1
	a.expect("PUT", path, edit, 409)
	edit["liveRevision"] = 2
	a.expect("PUT", path, edit, 200)
	if v := a.read("GET", path+"/versions/1", nil); v["document"] != "# 产品" {
		t.Fatal("old version mutated")
	}
	if next := get(b, "engineer-1"); next["revision"] != 2.0 || next["document"] != edit["document"] {
		t.Fatal("checkpoint broke stream", next)
	}
	after := obj{"client": "engineer-1", "since": 2, "updates": []any{json.RawMessage(`[7,[0,"!"]]`)}}
	b.expect("POST", endpoint, after, 200)
	if err := f.s.Close(); err != nil {
		t.Fatal(err)
	}
	f.open(false)
	if saved := get(a, "product-1"); saved["document"] != "# 🖋新产品!" || saved["revision"] != 3.0 {
		t.Fatal("draft did not survive restart", saved)
	}
	if got := a.read("GET", endpoint+"?client=product-1&since=2", nil); len(got["updates"].([]any)) != 1 || got["document"] != nil {
		t.Fatal("expected delta", got)
	}
	if _, err := f.s.db.Exec("DELETE FROM live_edits WHERE seq<=2"); err != nil {
		t.Fatal(err)
	}
	if got := a.read("GET", endpoint+"?client=product-1&since=0", nil); got["document"] != "# 🖋新产品!" {
		t.Fatal("missing snapshot after compaction", got)
	}
	grant("viewer")
	b.expect("POST", endpoint, after, 403)
	b.expect("GET", endpoint+"?client=engineer-1", nil, 403)
}

func TestLiveAtomicBatchAndMCPVersion(t *testing.T) {
	f := newAPIFixture(t, false)
	c := f.register("负责人")
	path := c.project("设计")
	endpoint := path + "/live"
	badBatch := obj{"since": 0, "client": "product2", "updates": []any{json.RawMessage(`[4,[0,"!"]]`), json.RawMessage(`[6]`)}}
	c.expect("POST", endpoint, badBatch, 400)
	if got := c.read("GET", endpoint+"?client=product2", nil); got["revision"] != 0.0 || got["document"] != "# 产品" {
		t.Fatal("partial batch applied", got)
	}
	token := c.token(path, "edit")
	token.expect("PUT", path, apiChange(1), 200)
	got := c.read("GET", endpoint+"?client=product2&since=0", nil)
	if got["revision"] != 1.0 || len(got["updates"].([]any)) != 1 {
		t.Fatal("MCP save missing from live stream", got)
	}
	if got := c.read("GET", endpoint+"?client=product2", nil); got["document"] != "# 需求" {
		t.Fatal("MCP text not current", got)
	}
}

func TestLiveReadDuringWriteAndCheckpointRace(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, other := f.register("owner"), f.register("editor")
	path := owner.project("交接")
	owner.expect("POST", path+"/members", obj{"name": "editor", "role": "editor"}, 200)
	endpoint := path + "/live"
	read := endpoint + "?client=product-1"
	owner.expect("POST", endpoint, obj{"client": "product-1", "since": 0, "updates": []any{json.RawMessage(`[4,[0,"甲"]]`)}}, 200)
	// The reader must see a consistent pre-commit snapshot without waiting for
	// the writer's transaction to finish.
	tx, err := f.s.db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback()
	if _, err := tx.Exec("UPDATE live_documents SET document='uncommitted'"); err != nil {
		t.Fatal(err)
	}
	seen := make(chan string, 1)
	go func() {
		resp := other.send("GET", read, nil)
		var r liveReply
		if json.Unmarshal(resp.Body.Bytes(), &r) == nil && r.Document != nil {
			seen <- *r.Document
			return
		}
		seen <- "invalid response"
	}()
	select {
	case s := <-seen:
		if s != "# 产品甲" {
			t.Fatal("read isolation", s)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("reader blocked by writer")
	}
	if err := tx.Rollback(); err != nil {
		t.Fatal(err)
	}
	publish := apiChange(1)
	publish["liveRevision"] = 1
	publish["document"] = "# 产品甲"
	push := obj{"client": "engineer-1", "since": 1, "updates": []any{json.RawMessage(`[5,[0,"乙"]]`)}}
	saved, edited := make(chan int, 1), make(chan int, 1)
	start := make(chan struct{})
	go func() { <-start; saved <- owner.send("PUT", path, publish).Code }()
	go func() { <-start; edited <- other.send("POST", endpoint, push).Code }()
	close(start)
	code := <-saved
	if status := <-edited; status != 200 {
		t.Fatal("edit failed", status)
	}
	snap := owner.read("GET", path, nil)
	switch code {
	case 200:
		if snap["version"] != 2.0 || snap["document"] != "# 产品甲" {
			t.Fatal("wrong checkpoint", snap)
		}
	case 409:
		if snap["version"] != 1.0 || snap["document"] != "# 产品" {
			t.Fatal("wrong conflict", snap)
		}
	default:
		t.Fatal("unexpected save status", code)
	}
	if working := owner.read("GET", read, nil); working["revision"] != 2.0 || working["document"] != "# 产品甲乙" {
		t.Fatal("edit lost during checkpoint", working)
	}
}
