package main

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"database/sql"
	"encoding/base64"
	"errors"
	"forma/internal/mcpgrant"
	"net"
	"net/http"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/mattn/go-sqlite3"
	"golang.org/x/crypto/bcrypt"
)

const sessionLifetime = 7 * 24 * time.Hour
const passwordCost = 11

var username = regexp.MustCompile(`^[\p{Han}a-zA-Z0-9_-]{2,32}$`)

func secret(prefix string) string {
	var b [32]byte
	rand.Read(b[:])
	return prefix + base64.RawURLEncoding.EncodeToString(b[:])
}
func digest(secret string) []byte {
	h := sha256.Sum256([]byte(secret))
	return h[:]
}

// Bound work before bcrypt, even when IPs or names are rotated. No untrusted
// forwarded IP headers. The proxy can enforce additional per-client limits.
type authLimiter struct {
	mu     sync.Mutex
	counts map[string]int
	until  time.Time
}

func (a *authLimiter) take(ip, name string) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := time.Now()
	if now.After(a.until) {
		a.counts = make(map[string]int)
		a.until = now.Add(5 * time.Minute)
	}
	host, account := "ip:"+ip, "name:"+strings.ToLower(name)
	if a.counts[host] >= 80 || a.counts[account] >= 12 || len(a.counts) >= 20000 {
		return false
	}
	a.counts[host]++
	a.counts[account]++
	return true
}

func (s *store) cookieName() string {
	if s.secure {
		return "__Host-forma"
	}
	return "forma_session"
}

func (s *store) cookie(w http.ResponseWriter, value string, maxAge int) {
	http.SetCookie(w, &http.Cookie{Name: s.cookieName(), Value: value, Path: "/", MaxAge: maxAge, HttpOnly: true,
		SameSite: http.SameSiteLaxMode, Secure: s.secure})
}

func (s *store) allowAuth(r *http.Request, name string) bool {
	ip, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		ip = r.RemoteAddr
	}
	return s.attempts.take(ip, name)
}

func (s *store) authenticate(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Authorization") != "" {
		respond(w, nil, forbidden)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	var in struct{ Name, Password, Code string }
	if err := decode(r, &in); err != nil {
		respond(w, nil, err)
		return
	}
	name := strings.TrimSpace(in.Name)
	if !username.MatchString(name) || len(in.Password) < 10 || len(in.Password) > 72 {
		respond(w, nil, bad("用户名为 2–32 位汉字、字母、数字、下划线或短横线，密码为 10–72 字节"))
		return
	}
	if !s.allowAuth(r, name) {
		respond(w, nil, tooMany)
		return
	}
	register := r.URL.Path == "/api/register"
	if register && s.registrationCode != "" && subtle.ConstantTimeCompare(digest(in.Code), digest(s.registrationCode)) != 1 {
		respond(w, nil, &problem{403, "注册码无效"})
		return
	}
	select {
	case s.hashing <- struct{}{}:
		defer func() { <-s.hashing }()
	default:
		respond(w, nil, tooMany)
		return
	}
	u, cookie, err := s.login(r, register, name, in.Password)
	if err == nil {
		s.cookie(w, cookie, int(sessionLifetime.Seconds()))
	}
	respond(w, u, err)
}

func (s *store) login(r *http.Request, register bool, name, password string) (user, string, error) {
	var u user
	var hash []byte
	var err error
	if register {
		u = user{ID: rand.Text(), Name: name}
		hash, err = bcrypt.GenerateFromPassword([]byte(password), passwordCost)
		if err != nil {
			return user{}, "", err
		}
	} else {
		err = s.readers.QueryRowContext(r.Context(), "SELECT id,name,password FROM users WHERE name=?", name).Scan(&u.ID, &u.Name, &hash)
		if errors.Is(err, sql.ErrNoRows) {
			// Keep the unknown-user path comparable to a wrong password.
			_, _ = bcrypt.GenerateFromPassword([]byte(password), passwordCost)
			return user{}, "", &problem{401, "用户名或密码不正确"}
		}
		if err != nil {
			return user{}, "", err
		}
		if bcrypt.CompareHashAndPassword(hash, []byte(password)) != nil {
			return user{}, "", &problem{401, "用户名或密码不正确"}
		}
	}
	tx, err := s.db.BeginTx(r.Context(), nil)
	if err != nil {
		return user{}, "", err
	}
	defer tx.Rollback()
	if register {
		_, err = tx.Exec("INSERT INTO users(id,name,password,created) VALUES(?,?,?,?)", u.ID, name, hash, timestamp())
		if err != nil {
			var se sqlite3.Error
			if errors.As(err, &se) && se.ExtendedCode == sqlite3.ErrConstraintUnique {
				return user{}, "", &problem{409, "用户名已被使用"}
			}
			return user{}, "", err
		}
	}
	// A password may have changed while bcrypt ran outside the write lock.
	// Never issue a fresh session based on a stale password hash.
	if !register {
		var current bool
		if err := tx.QueryRow("SELECT EXISTS(SELECT 1 FROM users WHERE id=? AND password=?)", u.ID, hash).Scan(&current); err != nil {
			return user{}, "", err
		}
		if !current {
			return user{}, "", noSession
		}
	}
	if _, err = tx.Exec("DELETE FROM sessions WHERE expires<=?", time.Now().Unix()); err != nil {
		return user{}, "", err
	}
	if old, e := r.Cookie(s.cookieName()); e == nil {
		if _, err = tx.Exec("DELETE FROM sessions WHERE digest=?", digest(old.Value)); err != nil {
			return user{}, "", err
		}
	}
	token := secret("fs_")
	if _, err = tx.Exec("INSERT INTO sessions(digest,user_id,expires) VALUES(?,?,?)", digest(token), u.ID, time.Now().Add(sessionLifetime).Unix()); err != nil {
		return user{}, "", err
	}
	return u, token, tx.Commit()
}

func (s *store) logout(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Authorization") != "" {
		respond(w, nil, forbidden)
		return
	}
	var err error
	if c, e := r.Cookie(s.cookieName()); e == nil {
		if expected := r.Header.Get("X-Forma-User"); expected != "" {
			result, e := s.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE digest=? AND user_id=?", digest(c.Value), expected)
			if e != nil {
				respond(w, nil, e)
				return
			}
			if n, e := result.RowsAffected(); e != nil || n != 1 {
				respond(w, nil, noSession)
				return
			}
		} else {
			_, err = s.db.ExecContext(r.Context(), "DELETE FROM sessions WHERE digest=?", digest(c.Value))
		}
	}
	s.cookie(w, "", -1)
	respond(w, nil, err)
}

var rank = map[string]int{"viewer": 1, "commenter": 2, "editor": 3, "owner": 4}
var scopeRole = map[string]string{"read": "viewer", "comment": "commenter", "edit": "editor"}

func (s *store) authorize(q *request, need string, allowMCP bool) error {
	if header := q.Header.Get("Authorization"); header != "" {
		if !allowMCP {
			return forbidden
		}
		raw, ok := strings.CutPrefix(header, "Bearer ")
		if !ok || len(q.Header.Values("Authorization")) != 1 || !strings.HasPrefix(raw, "fm_") {
			return noSession
		}
		var scope string
		err := q.tx.QueryRow(`SELECT t.id,u.id,u.name,m.role,t.scope FROM tokens t
    JOIN members m ON m.project=t.project AND m.user_id=t.user_id JOIN users u ON t.user_id=u.id
    WHERE t.digest=? AND t.expires>? AND t.project=?`, mcpgrant.Digest(raw, q.project), time.Now().Unix(), q.project).Scan(&q.tokenID, &q.user.ID, &q.user.Name, &q.role, &scope)
		if errors.Is(err, sql.ErrNoRows) {
			return noSession
		}
		if err != nil {
			return err
		}
		q.role = effectiveRole(q.role, scope)
	} else {
		c, err := q.Cookie(s.cookieName())
		if err != nil {
			return noSession
		}
		err = q.tx.QueryRow(`SELECT u.id,u.name FROM users u JOIN sessions s ON s.user_id=u.id
                       WHERE s.digest=? AND s.expires>?`, digest(c.Value), time.Now().Unix()).Scan(&q.user.ID, &q.user.Name)
		if errors.Is(err, sql.ErrNoRows) {
			return noSession
		}
		if err != nil {
			return err
		}
		// An older tab must not silently write in the name of a different signed-in user.
		if expected := q.Header.Get("X-Forma-User"); expected != "" && expected != q.user.ID {
			return noSession
		}
		if need == "" {
			return nil
		}
		if err := q.tx.QueryRow("SELECT role FROM members WHERE project=? AND user_id=?", q.project, q.user.ID).Scan(&q.role); err != nil {
			return err
		}
	}
	if rank[need] == 0 || rank[q.role] < rank[need] {
		return forbidden
	}
	return nil
}

func effectiveRole(role, scope string) string {
	if rank[role] > rank[scopeRole[scope]] {
		return scopeRole[scope]
	}
	return role
}

func (s *store) mcpAuth(token string) (string, string, bool) {
	if !strings.HasPrefix(token, "fm_") {
		return "", "", false
	}
	var project, role, scope string
	err := s.readers.QueryRow(`SELECT t.project,m.role,t.scope FROM tokens t
 JOIN members m ON m.project=t.project AND m.user_id=t.user_id
 WHERE t.digest=? AND t.expires>?`, digest(token), time.Now().Unix()).Scan(&project, &role, &scope)
	return project, effectiveRole(role, scope), err == nil
}

func (s *store) changePassword(w http.ResponseWriter, r *http.Request) {
	if r.Header.Get("Authorization") != "" {
		respond(w, nil, forbidden)
		return
	}
	c, err := r.Cookie(s.cookieName())
	if err != nil {
		respond(w, nil, noSession)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	var in struct{ CurrentPassword, NewPassword string }
	if err := decode(r, &in); err != nil {
		respond(w, nil, err)
		return
	}
	if len(in.NewPassword) < 10 || len(in.NewPassword) > 72 || in.NewPassword == in.CurrentPassword {
		respond(w, nil, bad("新密码应为 10–72 字节，且不能与当前密码相同"))
		return
	}
	err = s.rotatePassword(r, digest(c.Value), in.CurrentPassword, in.NewPassword)
	if err == nil {
		s.cookie(w, "", -1)
	}
	respond(w, nil, err)
}

func (s *store) rotatePassword(r *http.Request, session []byte, current, next string) error {
	var u user
	var old []byte
	err := s.readers.QueryRowContext(r.Context(), `SELECT u.id,u.name,u.password FROM sessions s
  JOIN users u ON u.id=s.user_id WHERE s.digest=? AND s.expires>?`, session, time.Now().Unix()).Scan(&u.ID, &u.Name, &old)
	if errors.Is(err, sql.ErrNoRows) {
		return noSession
	}
	if err != nil {
		return err
	}
	if expected := r.Header.Get("X-Forma-User"); expected != "" && expected != u.ID {
		return noSession
	}
	if !s.allowAuth(r, u.Name) {
		return tooMany
	}
	select {
	case s.hashing <- struct{}{}:
		defer func() { <-s.hashing }()
	default:
		return tooMany
	}
	if len(current) < 10 || len(current) > 72 || bcrypt.CompareHashAndPassword(old, []byte(current)) != nil {
		return &problem{403, "当前密码不正确"}
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(next), passwordCost)
	if err != nil {
		return err
	}
	tx, err := s.db.BeginTx(r.Context(), nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec(`UPDATE users SET password=? WHERE id=? AND password=? AND
   EXISTS(SELECT 1 FROM sessions WHERE digest=? AND user_id=? AND expires>?)`,
		hash, u.ID, old, session, u.ID, time.Now().Unix())
	if err != nil {
		return err
	}
	if n, err := result.RowsAffected(); err != nil {
		return err
	} else if n != 1 {
		return noSession
	}
	_, err = tx.Exec(`INSERT INTO events(project,author,via,action,created)
   SELECT DISTINCT project,user_id,'','撤销个人 MCP 令牌',? FROM tokens WHERE user_id=?`, timestamp(), u.ID)
	if err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM tokens WHERE user_id=?", u.ID); err != nil {
		return err
	}
	if _, err = tx.Exec("DELETE FROM sessions WHERE user_id=?", u.ID); err != nil {
		return err
	}
	return tx.Commit()
}
