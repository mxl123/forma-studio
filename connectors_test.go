package main

import (
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

func TestConnectorConfiguration(t *testing.T) {
	path := filepath.Join(t.TempDir(), "connectors.json")
	t.Setenv("FORMA_SECRET_TEST", "fixture-value")
	t.Setenv("FORMA_SECRET_EMPTY", "")
	t.Setenv("FORMA_SECRET_BAD", "invalid\r\nheader")
	write := func(value any) (map[string][]connector, error) {
		t.Helper()
		raw, err := json.Marshal(value)
		if err != nil {
			t.Fatal(err)
		}
		if err = os.WriteFile(path, raw, 0600); err != nil {
			t.Fatal(err)
		}
		return readConnectors(path)
	}
	base := obj{"id": "availability-v1", "name": "查余量", "project": "workspace-A", "method": "GET", "url": "https://example.invalid/slots", "params": []string{"date", "party-size"}, "tokenEnv": "FORMA_SECRET_TEST", "sendActor": true}
	other := maps.Clone(base)
	other["project"] = "workspace-B"
	other["url"] = "http://127.0.0.1:1234/slots"
	registry, err := write([]obj{base, other})
	if err != nil || len(registry) != 2 || len(registry["workspace-A"]) != 1 || registry["workspace-A"][0].token != "fixture-value" {
		t.Fatal("valid project-specific registry rejected")
	}
	if config, err := readConnectors(""); err != nil || len(config) > 0 {
		t.Fatal("expected empty catalog without config")
	}
	for _, patch := range []obj{
		{"id": "bad/path"}, {"id": "constructor"}, {"project": "bad/path"}, {"method": "DELETE"}, {"url": "http://example.invalid/slots"},
		{"url": "https://user@example.invalid/slots"}, {"url": "https://example.invalid/slots?token=x"}, {"url": "https://example.invalid/#fragment"},
		{"url": "file:///tmp/example"}, {"params": nil}, {"params": []string{"q", "q"}}, {"params": []string{"__proto__"}}, {"params": make([]string, 33)},
		{"tokenEnv": "OTHER_VARIABLE"}, {"tokenEnv": "FORMA_SECRET_EMPTY"}, {"tokenEnv": "FORMA_SECRET_BAD"}, {"unexpected": true},
	} {
		cfg := maps.Clone(base)
		maps.Copy(cfg, patch)
		if _, err = write([]obj{cfg}); err == nil || strings.Contains(err.Error(), "fixture-value") {
			t.Errorf("invalid connector accepted or secret leaked: %v", patch)
		}
	}
	for _, bad := range []any{nil, obj{}, []obj{base, base}, make([]obj, 513)} {
		if _, err = write(bad); err == nil {
			t.Fatal("invalid registry accepted")
		}
	}
	if err := os.WriteFile(path, []byte("[] []"), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err = readConnectors(path); err == nil {
		t.Fatal("trailing JSON accepted")
	}
}

func connectorFixture(id, method, url string, keys ...string) connector {
	if keys == nil {
		keys = []string{}
	}
	return connector{connectorInfo: connectorInfo{ID: id, Name: "测试接口", Method: method, Params: keys}, URL: url}
}

func TestConnectorAuthorizationAndTransport(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor, viewer := f.register("项目负责人"), f.register("体验设计"), f.register("评审成员")
	path := owner.project("接口转发")
	id := strings.TrimPrefix(path, "/projects/")
	endpoint := path + "/connectors"
	owner.expect("POST", path+"/members", obj{"name": "体验设计", "role": "editor"}, 200)
	owner.expect("POST", path+"/members", obj{"name": "评审成员", "role": "viewer"}, 200)
	var calls atomic.Int32
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Header.Get("Cookie") != "" || r.Header.Get("Origin") != "" || r.Header.Get("X-Forma-User") != "" || r.Header.Get("Accept") != "application/json" {
			t.Error("unexpected forwarded headers")
		}
		switch r.URL.Path {
		case "/query":
			if r.Method != "GET" || r.Header.Get("Authorization") != "" || r.Header.Get("X-Forma-Actor") != "" || r.Header.Get("X-Forma-Project") != "" {
				t.Error("unexpected GET headers")
			}
			query := r.URL.Query()
			if len(query) != 3 || query.Get("q") != "茶 &?/#=+" || query.Get("n") != "2" || query.Get("available") != "true" {
				t.Error("GET changed scalar query")
			}
			w.Header().Set("Content-Type", "application/vnd.demo+json; charset=utf-8")
			io.WriteString(w, `[{"ok":true}]`)
		case "/reserve":
			if r.Method != "POST" || r.Header.Get("Authorization") != "Bearer fixture-only" || r.Header.Get("X-Forma-Project") != id || r.Header.Get("X-Forma-Actor") == "" || r.Header.Get("Content-Type") != "application/json" || r.URL.RawQuery != "" {
				t.Error("POST lost configured headers")
			}
			var data obj
			if err := json.NewDecoder(r.Body).Decode(&data); err != nil || len(data) != 2 || data["n"] != float64(3) || data["active"] != false {
				t.Error("POST changed scalar JSON")
			}
			w.Header().Set("Set-Cookie", "private=fixture")
			w.Header().Set("Content-Type", "application/json")
			io.WriteString(w, `{"accepted":true}`)
		default:
			t.Error("unconfigured URL requested")
			http.NotFound(w, r)
		}
	}))
	defer upstream.Close()
	search := connectorFixture("list", "GET", upstream.URL+"/query", "q", "n", "available")
	reserve := connectorFixture("create", "POST", upstream.URL+"/reserve", "n", "active")
	reserve.token, reserve.SendActor, reserve.Project = "fixture-only", true, id
	f.s.connectors = map[string][]connector{id: {search, reserve}}
	valid := obj{"params": obj{"q": "茶 &?/#=+", "n": 2, "available": true}}
	apiClient{apiFixture: f}.expect("POST", endpoint+"/list", valid, 401)
	viewer.expect("GET", endpoint, nil, 403)
	viewer.expect("POST", endpoint+"/list", valid, 403)
	reader, agent := owner.token(path, "read"), owner.token(path, "edit")
	reader.expect("GET", endpoint, nil, 403)
	reader.expect("POST", endpoint+"/list", valid, 403)
	agent.expect("POST", endpoint+"/list", valid, 403)
	if len(agent.list(endpoint)) != 2 || len(editor.list(endpoint)) != 2 {
		t.Fatal("catalog unavailable to editors")
	}
	other := owner.project("隔离项目")
	owner.expect("POST", other+"/connectors/list", valid, 404)
	if len(owner.list(other+"/connectors")) != 0 {
		t.Fatal("cross-project connector exposed")
	}
	for _, params := range []any{nil, obj{}, obj{"q": "茶", "n": nil, "available": true}, obj{"q": "茶", "n": 4, "available": obj{}}, obj{"q": "茶", "n": 3, "extra": true}, obj{"n": 1, "q": "tea", "available": true, "unknown": 1}, obj{"q": strings.Repeat("x", 8500), "n": 0, "available": true}} {
		editor.expect("POST", endpoint+"/list", obj{"params": params}, 400)
	}
	editor.expect("POST", endpoint+"/list", obj{"url": upstream.URL, "params": valid["params"]}, 400)
	editor.expect("POST", endpoint+"/list", obj{"params": obj{"q": strings.Repeat("x", 70<<10)}}, 413)
	if calls.Load() != 0 {
		t.Fatal("unauthorized or invalid requests reached upstream")
	}
	get := editor.expect("POST", endpoint+"/list", valid, 200)
	if !strings.HasPrefix(get.Body.String(), "[") {
		t.Fatal("array response was wrapped")
	}
	post := owner.expect("POST", endpoint+"/create", obj{"params": obj{"n": 3, "active": false}}, 200)
	if !strings.Contains(post.Body.String(), "accepted") || post.Header().Get("Set-Cookie") != "" || calls.Load() != 2 {
		t.Fatal("invalid POST response or duplicate invocation")
	}
}

func TestConnectorResponses(t *testing.T) {
	f := newAPIFixture(t, false)
	owner := f.register("响应验证")
	path := owner.project("响应保护")
	id := strings.TrimPrefix(path, "/projects/")
	var redirected atomic.Bool
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("X-Private", "upstream-only")
		switch r.URL.Path {
		case "/target":
			redirected.Store(true)
		case "/redirect":
			http.Redirect(w, r, "/target", http.StatusTemporaryRedirect)
			return
		case "/error":
			w.WriteHeader(http.StatusForbidden)
		case "/html":
			w.Header().Set("Content-Type", "text/html")
		case "/empty":
			w.WriteHeader(http.StatusNoContent)
			return
		case "/scalar":
			io.WriteString(w, `"upstream-only"`)
			return
		case "/malformed":
			io.WriteString(w, `{"x":"upstream-only"`)
			return
		case "/large":
			fmt.Fprintf(w, `{"upstream-only":"%s"}`, strings.Repeat("x", 512<<10))
			return
		}
		io.WriteString(w, `{"detail":"upstream-only"}`)
	}))
	defer upstream.Close()
	tests := []string{"redirect", "error", "html", "scalar", "malformed", "large", "empty"}
	f.s.connectors = map[string][]connector{}
	for _, key := range tests {
		f.s.connectors[id] = append(f.s.connectors[id], connectorFixture(key, "GET", upstream.URL+"/"+key))
	}
	for _, key := range tests {
		status := 502
		if key == "empty" {
			status = 200
		}
		result := owner.expect("POST", path+"/connectors/"+key, obj{"params": obj{}}, status)
		if strings.Contains(result.Body.String(), "upstream-only") || result.Header().Get("X-Private") != "" || result.Header().Get("Location") != "" {
			t.Fatal("upstream error data leaked", key)
		}
	}
	if redirected.Load() {
		t.Fatal("redirect followed")
	}
}

func TestConnectorWaitRechecksAccess(t *testing.T) {
	f := newAPIFixture(t, false)
	owner, editor := f.register("资源负责人"), f.register("临时编辑")
	path := owner.project("权限变化")
	id := strings.TrimPrefix(path, "/projects/")
	owner.expect("POST", path+"/members", obj{"name": "临时编辑", "role": "editor"}, 200)
	started, release := make(chan struct{}), make(chan struct{})
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-release
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"private":"withheld"}`)
	}))
	defer upstream.Close()
	defer func() {
		select {
		case <-release:
		default:
			close(release)
		}
	}()
	f.s.connectors = map[string][]connector{id: {connectorFixture("slow", "GET", upstream.URL)}}
	pending := make(chan *httptest.ResponseRecorder, 1)
	go func() { pending <- editor.send("POST", path+"/connectors/slow", obj{"params": obj{}}) }()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("connector did not start")
	}
	changed := make(chan int, 1)
	go func() {
		changed <- owner.send("POST", path+"/members", obj{"name": "临时编辑", "role": "viewer"}).Code
	}()
	select {
	case code := <-changed:
		if code != 200 {
			t.Fatal("failed to downgrade editor", code)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("upstream held the SQLite writer")
	}
	close(release)
	select {
	case result := <-pending:
		if result.Code != 403 || strings.Contains(result.Body.String(), "withheld") {
			t.Fatal("response escaped after access changed")
		}
	case <-time.After(3 * time.Second):
		t.Fatal("no response after releasing upstream")
	}
}

func TestConnectorGETDecimalParameters(t *testing.T) {
	upstream := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if q.Get("id") != "9007199254740991" || q.Get("factor") != "-0.00000001" || q.Get("quantity") != "1000000" {
			t.Error("expected plain decimal arguments")
		}
		w.WriteHeader(204)
	}))
	defer upstream.Close()
	c := connectorFixture("decimal", "GET", upstream.URL, "id", "factor", "quantity")
	if _, err := c.run(t.Context(), "", obj{"id": float64(9007199254740991), "factor": -1e-8, "quantity": 1e6}); err != nil {
		t.Fatal(err)
	}
}
