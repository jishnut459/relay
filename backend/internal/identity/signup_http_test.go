package identity

import (
	"bufio"
	"fmt"
	"io"
	"mime/quotedprintable"
	"net"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
)

// mailbox is a minimal SMTP server that hands each message to the test.
func mailbox(t *testing.T) (string, chan string) {
	t.Helper()
	l, e := net.Listen("tcp", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { l.Close() })
	out := make(chan string, 20)
	go func() {
		for {
			c, e := l.Accept()
			if e != nil {
				return
			}
			go func() {
				defer c.Close()
				fmt.Fprint(c, "220 test\r\n")
				r := bufio.NewReader(c)
				data := false
				var b strings.Builder
				for {
					line, e := r.ReadString('\n')
					if e != nil {
						return
					}
					switch {
					case data && line == ".\r\n":
						body, _ := io.ReadAll(quotedprintable.NewReader(strings.NewReader(b.String())))
						out <- string(body)
						data = false
						fmt.Fprint(c, "250 accepted\r\n")
					case data:
						b.WriteString(line)
					case strings.HasPrefix(line, "DATA"):
						data = true
						fmt.Fprint(c, "354 send\r\n")
					case strings.HasPrefix(line, "QUIT"):
						fmt.Fprint(c, "221 bye\r\n")
						return
					default:
						fmt.Fprint(c, "250 ok\r\n")
					}
				}
			}()
		}
	}()
	return l.Addr().String(), out
}

type signupAPI struct {
	t     *testing.T
	h     *HTTPHandler
	mux   *http.ServeMux
	store *Store
	mails chan string
}

func newSignupAPI(t *testing.T) *signupAPI {
	t.Helper()
	store := NewStore(testDatabase(t))
	addr, mails := mailbox(t)
	h := NewHTTPHandler(store)
	h.Local, h.Origin, h.SMTP = true, "http://localhost:3000", addr
	mux := http.NewServeMux()
	h.Register(mux)
	return &signupAPI{t: t, h: h, mux: mux, store: store, mails: mails}
}

func (a *signupAPI) post(path, body string, want int) *httptest.ResponseRecorder {
	a.t.Helper()
	r := httptest.NewRequest("POST", "/api/v1/auth/"+path, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	a.mux.ServeHTTP(w, r)
	if w.Code != want {
		a.t.Fatalf("%s: got %d want %d: %s", path, w.Code, want, w.Body.String())
	}
	return w
}

func (a *signupAPI) signup(email string, want int) *httptest.ResponseRecorder {
	a.t.Helper()
	return a.post("signup", fmt.Sprintf(`{"email":%q}`, email), want)
}

func (a *signupAPI) mail() string {
	a.t.Helper()
	select {
	case m := <-a.mails:
		return m
	default:
		a.t.Fatal("no email sent")
		return ""
	}
}

func verifyToken(t *testing.T, mail string) string {
	t.Helper()
	m := regexp.MustCompile(`/\?verify=([A-Za-z0-9_-]+)`).FindStringSubmatch(mail)
	if m == nil {
		t.Fatal("no verification link in", mail)
	}
	return m[1]
}

func confirmBody(token, password string) string {
	return fmt.Sprintf(`{"token":%q,"password":%q}`, token, password)
}

func TestSignupFlow(t *testing.T) {
	a := newSignupAPI(t)
	a.signup(" Owner@Example.TEST ", 202)
	mail := a.mail()
	if !strings.Contains(mail, "To: owner@example.test") || !strings.Contains(mail, "Subject: Verify your email") || !strings.Contains(mail, "24 hours") {
		t.Fatal(mail)
	}
	token := verifyToken(t, mail)
	login := fmt.Sprintf(`{"email":"owner@example.test","password":%q}`, testPassword)
	a.post("login", login, 401)
	a.post("signup/confirm", confirmBody(token, "weak"), 400)
	w := a.post("signup/confirm", confirmBody(token, testPassword), 204)
	cookies := w.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != SessionCookie || cookies[0].Value == "" {
		t.Fatal(cookies)
	}
	invalid := a.post("signup/confirm", confirmBody(token, testPassword), 400)
	if !strings.Contains(invalid.Body.String(), "This verification link is invalid or has expired") {
		t.Fatal(invalid.Body.String())
	}
	a.post("login", login, 204)
}

func TestSignupExistingAccount(t *testing.T) {
	a := newSignupAPI(t)
	if e := a.store.Register(t.Context(), "taken@example.test", testPassword); e != nil {
		t.Fatal(e)
	}
	existing := a.signup("taken@example.test", 202)
	mail := a.mail()
	fresh := a.signup("fresh@example.test", 202)
	if existing.Body.String() != fresh.Body.String() {
		t.Fatal("response reveals the account")
	}
	if !strings.Contains(mail, "Subject: You already have a Relay account") || !strings.Contains(mail, "/?forgot=1") || strings.Contains(mail, "verify=") {
		t.Fatal(mail)
	}
	if _, e := a.store.Login(t.Context(), "taken@example.test", testPassword); e != nil {
		t.Fatal("password changed", e)
	}
}

func TestSignupEmailLimit(t *testing.T) {
	a := newSignupAPI(t)
	if e := a.store.Register(t.Context(), "taken@example.test", testPassword); e != nil {
		t.Fatal(e)
	}
	for _, email := range []string{"taken@example.test", "fresh@example.test"} {
		for range 3 {
			a.signup(email, 202)
		}
		if w := a.signup(email, 429); w.Header().Get("Retry-After") != "900" {
			t.Fatal(w.Header())
		}
	}
}

func TestSignupDeliveryFailure(t *testing.T) {
	a := newSignupAPI(t)
	a.signup("retry@example.test", 202)
	token := verifyToken(t, a.mail())
	good := a.h.SMTP
	a.h.SMTP = "127.0.0.1:1"
	w := a.signup("retry@example.test", 503)
	if !strings.Contains(w.Body.String(), "Email delivery unavailable") {
		t.Fatal(w.Body.String())
	}
	a.h.SMTP = good
	a.post("signup/confirm", confirmBody(token, testPassword), 204)
}

func TestSignupInvite(t *testing.T) {
	a := newSignupAPI(t)
	token, hash, _ := NewSessionToken()
	if _, e := a.store.pool.Exec(t.Context(), `WITH w AS (INSERT INTO workspaces(name) VALUES('Acme') RETURNING id)
		INSERT INTO invitations(token_hash,workspace_id,email,role,expires_at) SELECT $1,id,'agent@example.test','agent',now()+interval '1 hour' FROM w`, hash[:]); e != nil {
		t.Fatal(e)
	}
	bad := a.post("signup/invite", confirmBody("garbage", testPassword), 400)
	if !strings.Contains(bad.Body.String(), "This invitation link is invalid or has expired") {
		t.Fatal(bad.Body.String())
	}
	a.post("signup/invite", confirmBody(token, "weak"), 400)
	if w := a.post("signup/invite", confirmBody(token, testPassword), 204); len(w.Result().Cookies()) != 1 {
		t.Fatal("no session")
	}
	taken := a.post("signup/invite", confirmBody(token, testPassword), 409)
	if !strings.Contains(taken.Body.String(), "An account already exists for this email. Sign in instead.") {
		t.Fatal(taken.Body.String())
	}
}
