package main

import (
	"encoding/json"
	"sort"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
	"unicode/utf8"
)

// CodeMirror describes unchanged spans by a length and replacements by
// [removedLength, ...insertedLines]. All lengths are UTF-16 code units.
// Consume source bytes directly without slicing through a surrogate pair.
func applyLive(source string, raw json.RawMessage) (string, error) {
	invalid := bad("协作变更与原文不匹配，请重新同步")
	if len(raw) == 0 || raw[0] != '[' || len(raw) > 4<<20 {
		return "", invalid
	}
	var parts []any
	if json.Unmarshal(raw, &parts) != nil || len(parts) > 32768 {
		return "", invalid
	}
	var out strings.Builder
	out.Grow(len(source))
	for _, part := range parts {
		change, replace := part.([]any)
		if replace {
			if len(change) == 0 {
				return "", invalid
			}
			part = change[0]
		}
		n, ok := part.(float64)
		if !ok || n < 0 || n > maxLiveDoc || n != float64(int(n)) || (!replace && n == 0) {
			return "", invalid
		}
		if replace && n == 0 && (len(change) == 1 || len(change) == 2 && change[1] == "") {
			return "", invalid
		}
		off := 0
		for remain := int(n); remain > 0; {
			if off >= len(source) {
				return "", invalid
			}
			r, size := utf8.DecodeRuneInString(source[off:])
			remain -= utf16.RuneLen(r)
			if remain < 0 {
				return "", invalid
			}
			off += size
		}
		if !replace {
			out.WriteString(source[:off])
		} else {
			for i, value := range change[1:] {
				s, ok := value.(string)
				if !ok || strings.ContainsAny(s, "\n\r\x00") {
					return "", invalid
				}
				if i > 0 {
					out.WriteByte('\n')
				}
				out.WriteString(s)
			}
		}
		source = source[off:]
		if out.Len() > maxLiveDoc {
			return "", bad("协作文档最大为 512 KiB")
		}
	}
	if source != "" {
		return "", invalid
	}
	return out.String(), nil
}

type liveVisitor struct {
	livePeer
	seen time.Time
}
type livePresence struct {
	mu      sync.Mutex
	rooms   map[string]map[string]liveVisitor
	cleaned time.Time
}

func newPresence() *livePresence {
	return &livePresence{rooms: make(map[string]map[string]liveVisitor)}
}

// Presence is ephemeral and scoped to this store. No per-keystroke heartbeat
// writes are required, and participants who close a tab disappear on timeout.
func (p *livePresence) update(project string, peer livePeer, active bool) []livePeer {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if now.Sub(p.cleaned) > time.Second {
		for project, room := range p.rooms {
			for id, v := range room {
				if now.Sub(v.seen) > 8*time.Second {
					delete(room, id)
				}
			}
			if len(room) == 0 {
				delete(p.rooms, project)
			}
		}
		p.cleaned = now
	}
	room := p.rooms[project]
	if room == nil && active {
		room = make(map[string]liveVisitor)
		p.rooms[project] = room
	}
	if _, ok := room[peer.Client]; active && (ok || len(room) < 64) {
		room[peer.Client] = liveVisitor{peer, now}
	} else {
		delete(room, peer.Client)
	}
	others := []livePeer{}
	for id, v := range room {
		if id != peer.Client {
			others = append(others, v.livePeer)
		}
	}
	sort.Slice(others, func(i, j int) bool { return others[i].Client < others[j].Client })
	return others
}
