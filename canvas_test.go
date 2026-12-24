package main

import (
	"bufio"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func canvasDraft(name string) obj {
	design := testDesign()
	design["pages"].([]obj)[0]["name"] = name
	return obj{"baseVersion": 1, "revision": 0, "design": design}
}

func TestCanvasConcurrencyAndApproval(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor, reader := f.register("负责人"), f.register("协同编辑"), f.register("评审人")
	path := owner.project("画布协作")
	canvas := path + "/canvas"
	owner.expect("POST", path+"/members", obj{"name": "协同编辑", "role": "editor"}, 200)
	owner.expect("POST", path+"/members", obj{"name": "评审人", "role": "viewer"}, 200)
	bot := editor.token(path, "edit")
	for _, c := range []apiClient{reader, bot} {
		c.expect("GET", canvas, nil, 403)
		c.expect("POST", canvas, canvasDraft("无权限"), 403)
	}
	owner.expect("POST", canvas, obj{"baseVersion": 1, "design": testDesign()}, 400)
	owner.expect("POST", canvas, obj{"baseVersion": 1, "revision": 0, "design": obj{}}, 400)
	owner.expect("POST", canvas, obj{"baseVersion": 2, "revision": 0, "design": testDesign()}, 409)
	for _, src := range []string{"/api" + path + "/assets/missing", "/api/projects/foreign/assets/image"} {
		owner.expect("POST", canvas, obj{"baseVersion": 1, "revision": 0, "design": imageDesign(src)}, 400)
	}
	changeStatus(owner, path, 1, "review", 200)
	var wg sync.WaitGroup
	results := make(chan int, 2)
	for i, c := range []apiClient{owner, editor} {
		wg.Go(func() { results <- c.send("POST", canvas, canvasDraft([]string{"甲", "乙"}[i])).Code })
	}
	wg.Wait()
	close(results)
	counts := map[int]int{}
	for status := range results {
		counts[status]++
	}
	if counts[200] != 1 || counts[409] != 1 {
		t.Fatal("lost concurrent edit", counts)
	}
	draft := editor.read("GET", canvas, nil)
	if draft["revision"] != float64(1) || draft["dirty"] != true || draft["author"] == "" || draft["design"] == nil {
		t.Fatal("missing draft", draft)
	}
	if owner.read("GET", canvas+"?since=1", nil)["design"] != nil {
		t.Fatal("unchanged design retransmitted")
	}
	if reader.read("GET", path, nil)["status"] != "review" {
		t.Fatal("draft changed published status")
	}
	changeStatus(owner, path, 1, "approved", 409)
	change := apiChange(1)
	owner.expect("PUT", path, change, 409)
	change["canvasRevision"] = 1
	owner.expect("PUT", path, change, 409)
	change["design"] = draft["design"]
	change["canvasRevision"] = 0
	editor.expect("PUT", path, change, 409)
	change["canvasRevision"] = 1
	bot.expect("PUT", path, change, 409)
	editor.expect("PUT", path, change, 200)
	saved := owner.read("GET", canvas, nil)
	if saved["version"] != float64(2) || saved["revision"] != float64(0) || saved["dirty"] != false {
		t.Fatal("working copy was not retired", saved)
	}
	editor.expect("POST", canvas, canvasDraft("迟到的修改"), 409)
	changeStatus(owner, path, 2, "review", 200)
	changeStatus(owner, path, 2, "approved", 200)
	newDraft := canvasDraft("新一轮")
	newDraft["baseVersion"] = 2
	editor.expect("POST", canvas, newDraft, 200)
	if res := reader.read("GET", path, nil); res["version"] != float64(2) || res["status"] != "approved" {
		t.Fatal("changed approved version", res)
	}
	owner.expect("POST", path+"/members", obj{"name": "协同编辑", "role": "viewer"}, 200)
	editor.expect("GET", canvas, nil, 403)
	if err := f.s.Close(); err != nil {
		t.Fatal(err)
	}
	f.open(false)
	if restored := owner.read("GET", canvas, nil); restored["dirty"] != true || restored["revision"] != float64(1) {
		t.Fatal("lost dirty canvas across restart", restored)
	}
}

func TestCanvasOnlyEventsDoNotReachViewers(t *testing.T) {
	var hub changeHub
	ch, end := hub.subscribe("one")
	defer end()
	hub.wake("two", "project")
	select {
	case <-ch:
		t.Fatal("wrong project notified")
	default:
	}
	hub.wake("one", "canvas")
	hub.wake("one", "canvas")
	if event := <-ch; event != "canvas" {
		t.Fatalf("canvas-only burst widened to %q", event)
	}
	hub.wake("one", "canvas")
	hub.wake("one", "project")
	if event := <-ch; event != "all" {
		t.Fatalf("lost mixed events: %q", event)
	}
}

func TestCanvasStreamRechecksAccess(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor := f.register("产品"), f.register("协作者")
	path := owner.project("私密项目")
	other := owner.project("独立项目")
	stream := path + "/stream"
	anon := apiClient{apiFixture: f}
	anon.expect("GET", stream, nil, 401)
	editor.expect("GET", stream, nil, 404)
	owner.token(path, "edit").expect("GET", stream, nil, 403)
	role := func(r string) { owner.expect("POST", path+"/members", obj{"name": "协作者", "role": r}, 200) }
	role("editor")
	memberID := editor.read("GET", "/me", nil)["id"].(string)
	server := httptest.NewServer(f.h)
	defer server.Close()
	client := server.Client()
	client.Timeout = 6 * time.Second
	req, _ := http.NewRequestWithContext(t.Context(), "GET", server.URL+"/api"+stream, nil)
	req.AddCookie(editor.cookie)
	resp, err := client.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" || resp.Header.Get("X-Accel-Buffering") != "no" {
		t.Fatal("SSE headers", resp.StatusCode, resp.Header)
	}
	scanner := bufio.NewScanner(resp.Body)
	event := func(want string) {
		t.Helper()
		for scanner.Scan() {
			line := scanner.Text()
			if line == "" || line == "retry: 800" || line == ": ping" {
				continue
			}
			if line != "data: "+want {
				t.Fatalf("expected %q, got %q", want, line)
			}
			return
		}
		t.Fatalf("missing %q: %v", want, scanner.Err())
	}
	event("all")
	owner.expect("POST", other+"/threads", obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "私密项目讨论"}, 200)
	owner.expect("POST", path+"/canvas", canvasDraft("未发布内容"), 200)
	event("canvas")
	role("viewer")
	event("project")
	draft := canvasDraft("另一个未发布内容")
	draft["revision"] = 1
	owner.expect("POST", path+"/canvas", draft, 200)
	owner.expect("POST", path+"/threads", obj{"baseVersion": 1, "anchor": obj{"type": "project"}, "body": "不会通过流发送的讨论内容"}, 200)
	event("project")
	owner.expect("DELETE", path+"/members/"+memberID, nil, 200)
	event("revoked")
	for scanner.Scan() {
		if scanner.Text() != "" {
			t.Fatal("unexpected data after revocation", scanner.Text())
		}
	}
	if err := scanner.Err(); err != nil && err != io.EOF {
		t.Fatal(err)
	}
	editor.expect("GET", stream, nil, 404)
}
