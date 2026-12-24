package main

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

const (
	testKey  = "isolated-rooms-test-key-only"
	testAuth = "Bearer " + testKey
	nextSlot = "/slots?day=1&slot=10"
	booking  = `{"date":"2028-03-01","slot":10,"seats":4,"topic":"  设计评审  "}`
)

// In UTC+8 this is Feb 29, so a day=1 query must return March 1.
var testNow = time.Date(2028, time.February, 28, 17, 0, 0, 0, time.UTC)

func startRooms(t *testing.T, file string, now time.Time) *httptest.Server {
	t.Helper()
	app, err := openRooms(file, testKey)
	if err != nil {
		t.Fatal(err)
	}
	app.now = func() time.Time { return now }
	server := httptest.NewServer(app)
	t.Cleanup(func() {
		server.Close()
		if err := app.db.Close(); err != nil {
			t.Error(err)
		}
	})
	return server
}

type roomReply struct {
	reservation
	Cancelled bool `json:"cancelled"`
	Status    int  `json:"status"`
}

// This helper also runs in goroutines. Return errors to the test goroutine.
func requestRoom(s *httptest.Server, auth, project, actor, path, body string) (int, roomReply, error) {
	var out roomReply
	method := http.MethodGet
	if body != "" {
		method = http.MethodPost
	}
	req, err := http.NewRequest(method, s.URL+path, strings.NewReader(body))
	if err != nil {
		return 0, out, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", auth)
	req.Header.Set("X-Forma-Project", project)
	req.Header.Set("X-Forma-Actor", actor)
	resp, err := s.Client().Do(req)
	if err != nil {
		return 0, out, err
	}
	defer resp.Body.Close()
	if resp.Header.Get("Cache-Control") != "no-store" || resp.Header.Get("Content-Type") != "application/json" {
		return 0, out, fmt.Errorf("unexpected response headers: %v", resp.Header)
	}
	// Fail if the service accidentally adds private fields such as actor ID.
	decoder := json.NewDecoder(resp.Body)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&out); err != nil {
		return 0, out, err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return 0, out, fmt.Errorf("unexpected data after JSON response")
	}
	if resp.StatusCode >= 400 && out != (roomReply{Status: resp.StatusCode}) {
		return 0, out, fmt.Errorf("unexpected error payload for HTTP %d", resp.StatusCode)
	}
	return resp.StatusCode, out, nil
}

func roomCall(t *testing.T, s *httptest.Server, project, actor, path, body string, want int) roomReply {
	t.Helper()
	got, out, err := requestRoom(s, testAuth, project, actor, path, body)
	if err != nil {
		t.Fatal(err)
	}
	if got != want {
		t.Fatalf("%s: got HTTP %d, want %d", path, got, want)
	}
	return out
}

func TestRoomsCompetingBookingsHaveOneWinner(t *testing.T) {
	s := startRooms(t, filepath.Join(t.TempDir(), "rooms.db"), testNow)
	const n = 16
	type result struct {
		actor  string
		status int
		reply  roomReply
		err    error
	}
	start := make(chan struct{})
	done := make(chan result, n)
	for i := range n {
		go func() {
			actor := fmt.Sprintf("reader-%d", i)
			<-start
			status, reply, err := requestRoom(s, testAuth, "project", actor, "/book", booking)
			done <- result{actor, status, reply, err}
		}()
	}
	close(start)
	var winner result
	var created, conflicts int
	for range n {
		r := <-done
		if r.err != nil {
			t.Error(r.err)
			continue
		}
		switch r.status {
		case http.StatusCreated:
			created++
			winner = r
		case http.StatusConflict:
			conflicts++
		default:
			t.Errorf("unexpected booking status %d", r.status)
		}
	}
	if created != 1 || conflicts != n-1 || winner.reply.Code == "" {
		t.Fatalf("created=%d conflicts=%d, expected one valid receipt and %d conflicts", created, conflicts, n-1)
	}
	got := roomCall(t, s, "project", winner.actor, nextSlot, "", 200)
	want := reservation{Date: "2028-03-01", Slot: 10, Seats: 4, Topic: "设计评审", Mine: true, Code: winner.reply.Code}
	if got.reservation != want {
		t.Fatalf("winner sees %+v, want %+v", got.reservation, want)
	}
}

func TestRoomsPermissionsAndStaleReceipt(t *testing.T) {
	s := startRooms(t, filepath.Join(t.TempDir(), "rooms.db"), testNow)
	book := func(project string) string {
		code := roomCall(t, s, project, "alice", "/book", booking, 201).Code
		if code == "" {
			t.Fatal("missing booking receipt")
		}
		return code
	}
	cancel := func(project, actor, code string, status int) {
		t.Helper()
		response := roomCall(t, s, project, actor, "/cancel", fmt.Sprintf(`{"code":%q}`, code), status)
		if response.Cancelled != (status == 200) {
			t.Fatalf("unexpected cancellation response: %+v", response)
		}
	}
	first := book("red")
	other := roomCall(t, s, "red", "bob", nextSlot, "", 200)
	if other.reservation != (reservation{Date: "2028-03-01", Slot: 10}) {
		t.Fatalf("other participant should see only a busy time slot, got %+v", other)
	}
	if !roomCall(t, s, "blue", "alice", nextSlot, "", 200).Available {
		t.Fatal("booking leaked between projects")
	}
	parallel := book("blue")
	cancel("red", "bob", first, 409)
	cancel("blue", "alice", first, 409)
	cancel("red", "alice", first, 200)
	if !roomCall(t, s, "red", "bob", nextSlot, "", 200).Available {
		t.Fatal("cancelled slot not released")
	}
	second := book("red")
	if second == first {
		t.Fatal("receipt reused after rebooking")
	}
	cancel("red", "alice", first, 409)
	for project, code := range map[string]string{"red": second, "blue": parallel} {
		current := roomCall(t, s, project, "alice", nextSlot, "", 200)
		if !current.Mine || current.Code != code {
			t.Fatalf("unexpected active booking in %s: %+v", project, current)
		}
	}
}

func TestRoomsSurviveReopenAndRejectLateCancellation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "rooms.db")
	var code string
	// Subtest cleanup closes both HTTP and SQLite before each reopen.
	t.Run("write", func(t *testing.T) {
		s := startRooms(t, path, testNow)
		code = roomCall(t, s, "p", "alice", "/book", booking, 201).Code
		if code == "" {
			t.Fatal("missing receipt")
		}
	})
	t.Run("read", func(t *testing.T) {
		s := startRooms(t, path, testNow)
		got := roomCall(t, s, "p", "alice", nextSlot, "", 200)
		if !got.Mine || got.Code != code || got.Topic != "设计评审" || got.Seats != 4 {
			t.Fatalf("lost booking: %+v", got)
		}
		roomCall(t, s, "p", "bob", "/book", booking, 409)
	})
	t.Run("at-start", func(t *testing.T) {
		s := startRooms(t, path, time.Date(2028, time.March, 1, 10, 0, 0, 0, shanghai))
		roomCall(t, s, "p", "alice", "/cancel", fmt.Sprintf(`{"code":%q}`, code), 409)
	})
}

func TestRoomsCapacityAndPayload(t *testing.T) {
	s := startRooms(t, filepath.Join(t.TempDir(), "rooms.db"), testNow)
	for _, seats := range []string{"-1", "0", "1", "7", "2.5", `"4"`, "null"} {
		body := strings.Replace(booking, `"seats":4`, `"seats":`+seats, 1)
		roomCall(t, s, "p", "alice", "/book", body, 400)
	}
	for _, body := range []string{
		strings.Replace(booking, "设计评审", " ", 1),
		strings.Replace(booking, "设计评审", strings.Repeat("字", 41), 1),
		strings.Replace(booking, `"slot":10`, `"slot":11`, 1),
		strings.TrimSuffix(booking, "}") + `,"actor":"bob"}`,
		booking + "{}",
		booking + strings.Repeat(" ", 4096),
	} {
		roomCall(t, s, "p", "alice", "/book", body, 400)
	}
	for _, day := range []string{"2028-02-29", "2028-03-04"} {
		roomCall(t, s, "p", "alice", "/book", strings.Replace(booking, "2028-03-01", day, 1), 409)
	}
	for _, seats := range []int{2, 6} {
		body := strings.Replace(booking, `"seats":4`, fmt.Sprintf(`"seats":%d`, seats), 1)
		roomCall(t, s, fmt.Sprintf("p%d", seats), "alice", "/book", body, 201)
	}
	if !roomCall(t, s, "p", "alice", nextSlot, "", 200).Available {
		t.Fatal("invalid input created a booking")
	}
}

func TestRoomsRequireAuthAndIdentity(t *testing.T) {
	s := startRooms(t, filepath.Join(t.TempDir(), "rooms.db"), testNow)
	for _, tc := range []struct{ auth, project, actor string }{
		{"", "p", "alice"},
		{testKey, "p", "alice"},
		{testAuth + "x", "p", "alice"},
		{testAuth, "", "alice"},
		{testAuth, "p", ""},
		{testAuth, "p/other", "alice"},
		{testAuth, "p", strings.Repeat("a", 65)},
	} {
		for path, body := range map[string]string{nextSlot: "", "/book": booking, "/cancel": `{"code":"old"}`} {
			code, _, err := requestRoom(s, tc.auth, tc.project, tc.actor, path, body)
			if err != nil || code != 403 {
				t.Fatalf("%s: expected HTTP 403, got %d (%v)", path, code, err)
			}
		}
	}
	if !roomCall(t, s, "p", "alice", nextSlot, "", 200).Available {
		t.Fatal("unauthorized booking changed state")
	}
}
