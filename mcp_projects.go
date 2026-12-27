package main

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"maps"
	"net/http"
	"slices"
	"time"

	"forma/internal/mcpgrant"
	"github.com/google/jsonschema-go/jsonschema"
	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type mcpTarget struct {
	ProjectID string `json:"projectId"`
	Title     string `json:"title"`
	Role      string `json:"role"`
	call      mcpCall
}

func (s *store) multiProjects(ctx context.Context, token string, base mcpCall) ([]mcpTarget, string, error) {
	rows, err := s.readers.QueryContext(ctx, `SELECT t.project,v.title,m.role,t.scope,t.digest FROM tokens t
 JOIN members m ON m.project=t.project AND m.user_id=t.user_id
 JOIN projects p ON p.id=t.project
 JOIN revisions v ON v.project=p.id AND v.version=p.version
 WHERE t.id LIKE ? AND t.expires>? ORDER BY t.project`, mcpgrant.Prefix(token)+"%", time.Now().Unix())
	if err != nil {
		return nil, "", err
	}
	defer rows.Close()
	var targets []mcpTarget
	var role string
	for rows.Next() {
		var item mcpTarget
		var scope string
		var stored []byte
		if err := rows.Scan(&item.ProjectID, &item.Title, &item.Role, &scope, &stored); err != nil {
			return nil, "", err
		}
		if subtle.ConstantTimeCompare(stored, mcpgrant.Digest(token, item.ProjectID)) != 1 {
			continue
		}
		item.Role = effectiveRole(item.Role, scope)
		if rank[item.Role] == 0 {
			continue
		}
		item.call = base
		item.call.project = item.ProjectID
		item.call.targetRole = item.Role
		if rank[item.Role] > rank[role] {
			role = item.Role
		}
		targets = append(targets, item)
	}
	return targets, role, rows.Err()
}

func multiHandler(s *store, api http.Handler) http.Handler {
	handlers := map[string]http.Handler{}
	for _, role := range []string{"viewer", "commenter", "editor"} {
		handlers[role] = mcpTransportHandler(mcpServer(role, true))
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token := r.Header.Get("Authorization")[len("Bearer "):]
		call := mcpCall{api: api, preview: http.HandlerFunc(s.mcpPreview), reviewStatus: http.HandlerFunc(s.mcpReviewStatus), auth: r.Header.Get("Authorization")}
		targets, role, err := s.multiProjects(r.Context(), token, call)
		if err != nil || handlers[role] == nil {
			w.Header().Set("WWW-Authenticate", `Bearer realm="forma"`)
			http.Error(w, "Invalid or expired project token", http.StatusUnauthorized)
			return
		}
		call.targets = targets
		handlers[role].ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), mcpKey{}, call)))
	})
}

func multiTools(s *mcp.Server) {
	mcp.AddTool(s, &mcp.Tool{Name: "list_projects", Description: "List only the projects granted to this connection and their effective roles. Use projectId from this list on every other tool.", Annotations: &mcp.ToolAnnotations{ReadOnlyHint: true, OpenWorldHint: new(false)}}, func(ctx context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, any, error) {
		c, ok := ctx.Value(mcpKey{}).(mcpCall)
		if !ok || len(c.targets) == 0 {
			return nil, nil, noSession
		}
		return nil, mcpObject{"projects": c.targets}, nil
	})
	s.AddReceivingMiddleware(routeProject)
}

// Keep all existing tool input contracts intact. The multi-project server
// advertises one extra routing argument and removes it before SDK validation.
// Never mutate cached schemas or persist a "current project" between calls.
func routeProject(next mcp.MethodHandler) mcp.MethodHandler {
	return func(ctx context.Context, method string, req mcp.Request) (mcp.Result, error) {
		if call, ok := req.(*mcp.CallToolRequest); ok && call.Params != nil && call.Params.Name != "list_projects" {
			var args map[string]json.RawMessage
			var id string
			if json.Unmarshal(call.Params.Arguments, &args) != nil || json.Unmarshal(args["projectId"], &id) != nil || id == "" {
				return nil, errors.New("请先运行 list_projects，再明确指定 projectId")
			}
			c, ok := ctx.Value(mcpKey{}).(mcpCall)
			if !ok {
				return nil, noSession
			}
			i := slices.IndexFunc(c.targets, func(t mcpTarget) bool { return t.ProjectID == id })
			if i < 0 {
				return nil, errors.New("项目未授权，请核对 list_projects")
			}
			target := c.targets[i]
			need := "viewer"
			switch call.Params.Name {
			case "add_comment", "reply_comment":
				need = "commenter"
			case "apply_design", "update_project":
				need = "editor"
			}
			if rank[target.Role] < rank[need] {
				return nil, forbidden
			}
			delete(args, "projectId")
			trimmed, err := json.Marshal(args)
			if err != nil {
				return nil, err
			}
			routed, params := *call, *call.Params
			params.Arguments = trimmed
			routed.Params = &params
			return next(context.WithValue(ctx, mcpKey{}, target.call), method, &routed)
		}
		result, err := next(ctx, method, req)
		if list, ok := result.(*mcp.ListToolsResult); ok && err == nil {
			for i, tool := range list.Tools {
				if tool.Name == "list_projects" {
					continue
				}
				schema, ok := tool.InputSchema.(*jsonschema.Schema)
				if !ok {
					return nil, errors.New("无法确定工具的项目参数")
				}
				copyTool, copySchema := *tool, *schema
				copySchema.Properties = maps.Clone(schema.Properties)
				if copySchema.Properties == nil {
					copySchema.Properties = map[string]*jsonschema.Schema{}
				}
				copySchema.Properties["projectId"] = &jsonschema.Schema{Type: "string", Description: "Explicit projectId returned by list_projects."}
				copySchema.Required = append(slices.Clone(schema.Required), "projectId")
				copyTool.InputSchema = &copySchema
				list.Tools[i] = &copyTool
			}
		}
		return result, err
	}
}
