// Package mcpgrant issues one bearer with an independently revocable row
// per project. No changes to existing single-project credentials are needed.
package mcpgrant

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"regexp"
	"slices"
	"strings"
)

const MaxProjects = 20
const multiPrefix = "fm_multi."

var projectID = regexp.MustCompile("^[a-zA-Z0-9_-]{1,64}$")

// Projects accepts exactly one representation. A stable order is important
// when multiple transactions lock the same memberships.
func Projects(single string, selected []string) ([]string, error) {
	if selected == nil && single != "" {
		selected = []string{single}
	} else if single != "" || len(selected) == 0 || len(selected) > MaxProjects {
		return nil, errors.New("请选择 1–20 个项目")
	}
	ids := slices.Clone(selected)
	slices.Sort(ids)
	for i, id := range ids {
		if !projectID.MatchString(id) || i > 0 && ids[i-1] == id {
			return nil, errors.New("项目编号无效或重复")
		}
	}
	return ids, nil
}

type Grant struct {
	ID      string
	Digest  []byte
	Project string
}

func Multi(token string) bool  { return strings.HasPrefix(token, multiPrefix) }
func GroupedID(id string) bool { return strings.HasPrefix(id, "mp-") }

// Prefix is a public lookup key only. Never use it to authenticate a
// request. Each row must pass the full project-specific digest check.
func Prefix(token string) string {
	h := sha256.Sum256([]byte("forma/grant-index\x00" + token))
	return "mp-" + hex.EncodeToString(h[:16]) + "-"
}

func Digest(token, project string) []byte {
	if Multi(token) {
		token += "\x00" + project
	}
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

func New(projects []string) (string, []Grant) {
	var b [32]byte
	rand.Read(b[:])
	prefix, idPrefix := "fm_", ""
	if len(projects) > 1 {
		prefix = multiPrefix
	}
	token := prefix + base64.RawURLEncoding.EncodeToString(b[:])
	if Multi(token) {
		idPrefix = Prefix(token)
	}
	grants := make([]Grant, len(projects))
	for i, id := range projects {
		grants[i] = Grant{ID: idPrefix + rand.Text(), Project: id, Digest: Digest(token, id)}
	}
	return token, grants
}
