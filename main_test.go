package main

import (
	"fmt"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"testing/fstest"
)

func TestOriginAndAccountBinding(t *testing.T) {
	f := newAPIFixture(t, false)
	client := f.register("测试人员")
	origin, _ := url.Parse("http://127.0.0.1:7821")
	h := router(f.s, origin, fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("Forma")}})
	request := func(method, path string, loggedIn bool, headers map[string]string, code int) string {
		t.Helper()
		r := httptest.NewRequest(method, origin.String()+path, strings.NewReader("{}"))
		if loggedIn {
			r.AddCookie(client.cookie)
		}
		for k, v := range headers {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("%s %s got %d want %d: %s", method, path, w.Code, code, w.Body.String())
		}
		if !strings.Contains(w.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
			t.Fatal("missing policy")
		}
		return w.Body.String()
	}
	guest := request("GET", "/api/config", false, nil, 200)
	if !strings.Contains(guest, `"user":null`) {
		t.Fatal(guest)
	}
	if !strings.Contains(request("GET", "/api/config", true, nil, 200), "测试人员") {
		t.Fatal("session not recognized")
	}
	request("GET", "/api/projects", true, map[string]string{"X-Forma-User": "stale-tab"}, 401)
	request("POST", "/api/projects", true, map[string]string{"Content-Type": "application/json"}, 403)
	request("POST", "/api/projects", true, map[string]string{"Origin": "https://other.invalid", "Content-Type": "application/json"}, 403)
	request("POST", "/api/projects", true, map[string]string{"Origin": origin.String(), "Content-Type": "text/plain"}, 415)
	request("POST", "/api/projects", true, map[string]string{"Origin": origin.String(), "Content-Type": "application/json", "X-Forma-User": "another-id"}, 401)
	request("GET", "/api/me", true, map[string]string{"Authorization": "Bearer invalid"}, 403)
	request("GET", "/healthz", false, nil, 200)
	request("GET", "/", false, nil, 200)
	request("GET", "/data/forma.db", false, nil, 404)
}

func TestDesignConstraints(t *testing.T) {
	template := `{"pages":[{"id":"home","name":"首页","device":"app","width":390,"height":844,"elements":[{"id":"test","type":"button","x":0,"y":1,"w":70,"h":40,%s}]}]}`
	for _, field := range []string{`"link":"gone"`, `"type":"html"`, `"x":-1`, `"w":1.2`, `"href":"example"`, `"X":90`, `"text":{}`, `"src":"https://other.invalid/a.png"`, `"bg":"url(x)"`, `"src":"data:image/svg+xml;base64,AAAA"`, `"src":"data:image/png;base64,AAAA"`} {
		if validateDesign([]byte(fmt.Sprintf(template, field))) == nil {
			t.Errorf("unexpectedly accepted %s", field)
		}
	}
	for _, field := range []string{`"link":"home"`, `"src":"/images/alps.webp"`, `"text":"你好","bg":"#6600ccff","align":"center"`} {
		if err := validateDesign([]byte(fmt.Sprintf(template, field))); err != nil {
			t.Errorf("rejected %s: %v", field, err)
		}
	}
}
