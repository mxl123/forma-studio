package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

// Only the operator's configuration defines a destination or credentials.
// No URL, header or secret reference can come from an imported design.
type connectorInfo struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Description string   `json:"description,omitempty"`
	Method      string   `json:"method"`
	Params      []string `json:"params"`
}
type connector struct {
	connectorInfo
	Project   string `json:"project"`
	URL       string `json:"url"`
	TokenEnv  string `json:"tokenEnv,omitempty"`
	SendActor bool   `json:"sendActor,omitempty"`
	token     string
}

func readConnectors(path string) (map[string][]connector, error) {
	if path == "" {
		return nil, nil
	}
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var list []connector
	dec := json.NewDecoder(f)
	dec.DisallowUnknownFields()
	if dec.Decode(&list) != nil || list == nil || len(list) > 512 || dec.Decode(new(any)) != io.EOF {
		return nil, errors.New("invalid FORMA_CONNECTORS_FILE, expected a single array of at most 512 connectors")
	}
	registry := make(map[string][]connector)
	for i, c := range list {
		invalid := fmt.Errorf("invalid connector #%d in FORMA_CONNECTORS_FILE", i+1)
		if !validConnectorKey(c.ID) || !idPattern.MatchString(c.Project) || !validText(c.Name, 60) || c.Description != "" && !validText(c.Description, 400) || !oneOf(c.Method, "GET POST") || c.Params == nil || len(c.Params) > 32 {
			return nil, invalid
		}
		for _, existing := range registry[c.Project] {
			if existing.ID == c.ID {
				return nil, invalid
			}
		}
		u, err := url.Parse(c.URL)
		if err != nil || u.Hostname() == "" || u.User != nil || u.Fragment != "" || u.RawQuery != "" || u.ForceQuery || u.Opaque != "" {
			return nil, invalid
		}
		if u.Scheme != "https" && !(u.Scheme == "http" && net.ParseIP(u.Hostname()).IsLoopback()) {
			return nil, invalid
		}
		seen := map[string]bool{}
		for _, name := range c.Params {
			if !validConnectorKey(name) || seen[name] {
				return nil, invalid
			}
			seen[name] = true
		}
		if c.TokenEnv != "" {
			if !strings.HasPrefix(c.TokenEnv, "FORMA_SECRET_") || !validConnectorKey(c.TokenEnv) {
				return nil, invalid
			}
			c.token = os.Getenv(c.TokenEnv)
			if c.token == "" || strings.ContainsAny(c.token, "\r\n") {
				return nil, invalid
			}
		}
		registry[c.Project] = append(registry[c.Project], c)
	}
	return registry, nil
}
func (s *store) connectorCatalog(q *request) (any, error) {
	out := []connectorInfo{}
	for _, c := range s.connectors[q.project] {
		out = append(out, c.connectorInfo)
	}
	return out, nil
}

// Keep a slow upstream entirely outside SQLite transactions. Recheck access
// before returning the result if the member lost access while waiting.
func (s *store) connectorActor(r *http.Request) (string, error) {
	tx, err := s.readers.BeginTx(r.Context(), nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	q := &request{Request: r, tx: tx, project: r.PathValue("id")}
	if err := s.authorize(q, "editor", false); err != nil {
		return "", err
	}
	return q.user.ID, nil
}
func (s *store) callConnector(w http.ResponseWriter, r *http.Request) {
	actor, err := s.connectorActor(r)
	if err != nil {
		respond(w, nil, err)
		return
	}
	project := r.PathValue("id")
	var c connector
	for _, entry := range s.connectors[project] {
		if entry.ID == r.PathValue("connector") {
			c = entry
			break
		}
	}
	if c.ID == "" {
		respond(w, nil, missing)
		return
	}
	var in struct {
		Params map[string]any `json:"params"`
	}
	r.Body = http.MaxBytesReader(w, r.Body, 64<<10)
	if err := decode(r, &in); err != nil {
		respond(w, nil, err)
		return
	}
	if !c.validParams(in.Params) {
		respond(w, nil, bad("请核对接口参数名、类型与长度"))
		return
	}
	select {
	case s.outbound <- struct{}{}:
		defer func() { <-s.outbound }()
	default:
		respond(w, nil, tooMany)
		return
	}
	result, err := c.run(r.Context(), actor, in.Params)
	if _, check := s.connectorActor(r); check != nil {
		respond(w, nil, check)
		return
	}
	respond(w, result, err)
}
func (c connector) validParams(input map[string]any) bool {
	if input == nil || len(input) != len(c.Params) {
		return false
	}
	for _, k := range c.Params {
		switch x := input[k].(type) {
		case float64:
			if x > 9007199254740991 || x < -9007199254740991 {
				return false
			}
		case bool:
		case string:
			if len(x) > 20000 || strings.IndexByte(x, 0) >= 0 {
				return false
			}
		default:
			return false
		}
	}
	return true
}

var connectorHTTP = &http.Client{
	Timeout:       10 * time.Second,
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	Transport:     &http.Transport{MaxIdleConns: 16, IdleConnTimeout: 30 * time.Second, MaxResponseHeaderBytes: 32 << 10, TLSHandshakeTimeout: 5 * time.Second},
}

func (c connector) run(ctx context.Context, actor string, params map[string]any) (any, error) {
	upstream := &problem{502, "接口暂时不可用，请核对服务状态"}
	endpoint := c.URL
	var body io.Reader
	if c.Method == "GET" {
		query := url.Values{}
		for k, v := range params {
			// IDs and other decimal fields must survive integer-only query
			// parsers. The default float formatting can emit exponents.
			if n, ok := v.(float64); ok {
				query.Set(k, strconv.FormatFloat(n, 'f', -1, 64))
			} else {
				query.Set(k, fmt.Sprint(v))
			}
		}
		if len(query) > 0 {
			endpoint += "?" + query.Encode()
		}
		if len(endpoint) > 8192 {
			return nil, bad("查询参数过长")
		}
	} else {
		raw, err := json.Marshal(params)
		if err != nil {
			return nil, bad("接口参数格式有误")
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, c.Method, endpoint, body)
	if err != nil {
		return nil, upstream
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if c.token != "" {
		req.Header.Set("Authorization", "Bearer "+c.token)
	}
	if c.SendActor {
		req.Header.Set("X-Forma-Actor", actor)
		req.Header.Set("X-Forma-Project", c.Project)
	}
	res, err := connectorHTTP.Do(req)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return nil, &problem{504, "请求超时，请先查询结果"}
		}
		return nil, upstream
	}
	defer res.Body.Close()
	if res.StatusCode < 200 || res.StatusCode >= 300 {
		return nil, &problem{502, fmt.Sprintf("接口返回 HTTP %d", res.StatusCode)}
	}
	if res.StatusCode == http.StatusNoContent {
		return map[string]any{"status": res.StatusCode}, nil
	}
	mimeType, _, _ := mime.ParseMediaType(res.Header.Get("Content-Type"))
	if mimeType != "application/json" && !strings.HasSuffix(mimeType, "+json") {
		return nil, &problem{502, "接口需要返回 JSON 数据"}
	}
	const limit = 512 << 10
	raw, err := io.ReadAll(io.LimitReader(res.Body, limit+1))
	if err != nil {
		return nil, upstream
	}
	if len(raw) > limit {
		return nil, &problem{502, "接口响应超过 512 KiB"}
	}
	raw = bytes.TrimSpace(raw)
	if !json.Valid(raw) || raw[0] != '{' && raw[0] != '[' {
		return nil, &problem{502, "接口需要返回 JSON 对象或数组"}
	}
	return json.RawMessage(raw), nil
}
