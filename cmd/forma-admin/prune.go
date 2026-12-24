package main

import (
	"database/sql"
	"errors"
	"fmt"
	"io"
	"regexp"
	"time"
)

const (
	imageRetention = 7 * 24 * time.Hour
	storedTime     = "2006-01-02T15:04:05.000Z"
)

// Limit work to old, unpinned content. A missing or malformed creation time
// is never sufficient evidence for deletion.
func stagedImages(tx *sql.Tx, cutoff time.Time) (map[string]map[string]int64, error) {
	rows, err := tx.Query(`SELECT project,id,length(content),created FROM images AS i
 WHERE created < ? AND NOT EXISTS (
 SELECT 1 FROM revision_images r WHERE r.project=i.project AND r.image_id=i.id)`, cutoff.Format(storedTime))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	candidates := make(map[string]map[string]int64)
	for rows.Next() {
		var project, id, timestamp string
		var size int64
		if err := rows.Scan(&project, &id, &size, &timestamp); err != nil {
			return nil, err
		}
		if created, err := time.Parse(storedTime, timestamp); err != nil || !created.Before(cutoff) {
			continue
		}
		if candidates[project] == nil {
			candidates[project] = make(map[string]int64)
		}
		candidates[project][id] = size
	}
	return candidates, rows.Err()
}

var imageReference = regexp.MustCompile(`/api/projects/[a-zA-Z0-9_-]{1,64}/assets/([a-zA-Z0-9_-]{1,64})`)

// Scan each candidate project once. Keep even literal URLs, pending rich
// canvas data, and live edit history. json_tree unescapes JSON strings before
// matching, including escaped slashes and Unicode-escaped characters. Scan
// revisions too as a second guard in case a reference index is incomplete.
func retainReferences(tx *sql.Tx, project string, candidates map[string]int64) error {
	rows, err := tx.Query(`
 SELECT document FROM live_documents WHERE project=?1
 UNION ALL SELECT j.atom FROM canvas_drafts d, json_tree(d.design) j
 WHERE d.project=?1 AND j.type='text' AND instr(j.atom,'/assets/')
 UNION ALL SELECT j.atom FROM live_edits e, json_tree(e.ops) j
 WHERE e.project=?1 AND j.type='text' AND instr(j.atom,'/assets/')
 UNION ALL SELECT document FROM revisions WHERE project=?1
 UNION ALL SELECT j.atom FROM revisions r, json_tree(r.design) j
 WHERE r.project=?1 AND j.type='text' AND instr(j.atom,'/assets/')`, project)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var text string
		if err := rows.Scan(&text); err != nil {
			return err
		}
		for _, match := range imageReference.FindAllStringSubmatch(text, -1) {
			delete(candidates, match[1])
		}
		if len(candidates) == 0 {
			break
		}
	}
	return rows.Err()
}

// Preview on a read-only connection. Applying always recomputes candidates
// after BEGIN IMMEDIATE so no save can interleave with reference checks.
func pruneImages(path string, apply bool, output io.Writer) error {
	mode, action := "ro", "dry-run"
	if apply {
		mode, action = "rw", "deleted"
	}
	db, err := open(path, mode)
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	var version int
	if err := tx.QueryRow("PRAGMA user_version").Scan(&version); err != nil {
		return err
	}
	if version != 3 {
		return errors.New("prune-images requires Forma schema version 3")
	}
	if err := check(tx); err != nil {
		return err
	}
	cutoff := time.Now().UTC().Add(-imageRetention).Truncate(time.Millisecond)
	staged, err := stagedImages(tx, cutoff)
	if err != nil {
		return err
	}
	var total int64
	var count, projects int
	for project, candidates := range staged {
		if err := retainReferences(tx, project, candidates); err != nil {
			return err
		}
		if len(candidates) > 0 {
			projects++
		}
		for id, size := range candidates {
			if apply {
				result, err := tx.Exec("DELETE FROM images WHERE project=? AND id=?", project, id)
				if err != nil {
					return err
				}
				if n, err := result.RowsAffected(); err != nil || n != 1 {
					return errors.New("unexpected deletion count, rolling back")
				}
			}
			count++
			total += size
		}
	}
	if err := tx.Commit(); err != nil {
		return err
	}
	_, err = fmt.Fprintf(output, "prune-images %s projects=%d images=%d bytes=%d older_than=%s\n", action, projects, count, total, cutoff.Format(storedTime))
	return err
}
