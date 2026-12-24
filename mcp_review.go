package main

import (
	"context"
	"net/http"
)

type reviewGroup struct {
	Role  string `json:"role"`
	State string `json:"state"`
	Count int    `json:"count"`
	Mine  bool   `json:"mine"`
}

type reviewSummary struct {
	Version           int           `json:"version"`
	Status            string        `json:"status"`
	Round             int           `json:"round"`
	UnresolvedThreads int           `json:"unresolvedThreads"`
	Reviews           []reviewGroup `json:"reviews"`
}

func mcpReadReviewStatus(ctx context.Context, c mcpCall, _ struct{}) (any, error) {
	c.api = c.reviewStatus
	var summary reviewSummary
	if err := c.request(ctx, "GET", "", nil, &summary); err != nil {
		return nil, err
	}
	return summary, nil
}

// Private in-process handler. The full browser review board and decision
// routes stay inaccessible to tokens. dispatch rechecks the token and
// membership inside the very same read transaction as the summary.
func (s *store) mcpReviewStatus(w http.ResponseWriter, r *http.Request) {
	call, ok := r.Context().Value(mcpKey{}).(mcpCall)
	if !ok || r.Method != http.MethodGet || r.Header.Get("Authorization") == "" {
		respond(w, nil, forbidden)
		return
	}
	r.SetPathValue("id", call.project)
	data, err := s.dispatch(r, "viewer", true, readReviewSummary)
	respond(w, data, err)
}

func readReviewSummary(q *request) (any, error) {
	var b reviewSummary
	// Earlier revisions can still have open discussions blocking delivery.
	err := q.tx.QueryRow(`SELECT version, status,
 (SELECT COUNT(*) FROM threads WHERE project=projects.id AND resolved=0)
 FROM projects WHERE id=?`, q.project).Scan(&b.Version, &b.Status, &b.UnresolvedThreads)
	if err != nil {
		return nil, err
	}
	b.Round, err = q.reviewRound(b.Version)
	if err != nil {
		return nil, err
	}
	rows, err := q.tx.Query(`SELECT role, state, COUNT(*), MAX(user_id=?)
 FROM review_tasks WHERE project=? AND version=?
 GROUP BY role, state ORDER BY role, state`, q.user.ID, q.project, b.Version)
	if err != nil {
		return nil, err
	}
	b.Reviews, err = collect(rows, func(g *reviewGroup) error {
		return rows.Scan(&g.Role, &g.State, &g.Count, &g.Mine)
	})
	return b, err
}
