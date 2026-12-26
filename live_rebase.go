package main

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
	"unicode/utf16"
)

// A CodeMirror ChangeSet with one contiguous replacement. Keep the original
// replacement encoded. Only the lengths of the unchanged runs may move.
type liveSplice struct {
	before, removed, added, after int
	change                        json.RawMessage
}

func parseLiveSplice(raw json.RawMessage) (liveSplice, bool) {
	var s liveSplice
	var parts []json.RawMessage
	if json.Unmarshal(raw, &parts) != nil || len(parts) == 0 || len(parts) > 3 {
		return s, false
	}
	if parts[0][0] != '[' {
		if json.Unmarshal(parts[0], &s.before) != nil || s.before <= 0 || s.before > maxLiveDoc {
			return s, false
		}
		parts = parts[1:]
	}
	if len(parts) == 2 {
		if json.Unmarshal(parts[1], &s.after) != nil || s.after <= 0 || s.after > maxLiveDoc {
			return s, false
		}
		parts = parts[:1]
	}
	var change []json.RawMessage
	if len(parts) != 1 || json.Unmarshal(parts[0], &change) != nil || len(change) == 0 ||
		bytes.Equal(change[0], []byte("null")) || json.Unmarshal(change[0], &s.removed) != nil ||
		s.removed < 0 || s.removed > maxLiveDoc || s.length() > maxLiveDoc {
		return s, false
	}
	s.change = parts[0]
	for i, part := range change[1:] {
		var line string
		if part[0] != '"' || json.Unmarshal(part, &line) != nil || strings.ContainsAny(line, "\n\r\x00") {
			return s, false
		}
		if i > 0 {
			s.added++
		}
		for _, r := range line {
			s.added += utf16.RuneLen(r)
		}
	}
	return s, (s.removed > 0 || s.added > 0) && s.before+s.added+s.after <= maxLiveDoc
}

func (s liveSplice) length() int { return s.before + s.removed + s.after }
func (s liveSplice) delta() int  { return s.added - s.removed }
func (s liveSplice) encode() json.RawMessage {
	out := []byte{'['}
	if s.before > 0 {
		out = append(strconv.AppendInt(out, int64(s.before), 10), ',')
	}
	out = append(out, s.change...)
	if s.after > 0 {
		out = strconv.AppendInt(append(out, ','), int64(s.after), 10)
	}
	return append(out, ']')
}

// Move both operations across one another. Equal-position inserts follow
// commit order. Do not guess at touching replacements, deletes or overlaps.
func transposeLive(local, remote *liveSplice) bool {
	if local.length() != remote.length() {
		return false
	}
	switch {
	case remote.before+remote.removed < local.before,
		remote.before == local.before && remote.removed == 0 && local.removed == 0:
		local.before += remote.delta()
		remote.after += local.delta()
	case local.before+local.removed < remote.before:
		remote.before += local.delta()
		local.after += remote.delta()
	default:
		return false
	}
	return true
}

// A stale POST can also be a retry of a committed batch. Require a complete,
// short run of other editors' operations. Keep the original request intact
// unless every operation maps. The regular UTF-16 and size checks still run.
func rebaseLiveBatch(in *liveRequest, client string, history liveReply) bool {
	const maxBytes = 64 << 10
	if len(in.Updates) == 0 || len(in.Updates) > maxLiveBatch ||
		history.Document != nil || len(history.Updates) == 0 || len(history.Updates) > 64 ||
		history.Revision-in.Since != len(history.Updates) {
		return false
	}
	over := make([]liveSplice, len(history.Updates))
	size := 0
	for i, entry := range history.Updates {
		size += len(entry.Changes)
		if size > maxBytes || entry.ClientID == client || strings.HasPrefix(entry.ClientID, "version:") {
			return false
		}
		change, ok := parseLiveSplice(entry.Changes)
		if !ok {
			return false
		}
		over[i] = change
	}
	mapped := make([]json.RawMessage, len(in.Updates))
	for i, raw := range in.Updates {
		size += len(raw)
		if size > maxBytes {
			return false
		}
		change, ok := parseLiveSplice(raw)
		if !ok {
			return false
		}
		for j := range over {
			if !transposeLive(&change, &over[j]) {
				return false
			}
		}
		mapped[i] = change.encode()
	}
	// Presence is relative to the sender's text after its own batch.
	for _, change := range over {
		for _, pos := range []*int{&in.Anchor, &in.Head} {
			if *pos > change.before+change.removed {
				*pos += change.delta()
			} else if *pos > change.before {
				*pos = change.before + change.added
			}
		}
	}
	in.Updates = mapped
	return true
}
