package support

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"io"
	"mime"
	"mime/multipart"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
	"time"
)

// accounts creates test users in the database of the running test. Tests in
// this package do not run in parallel.
var accounts *identity.Store

// Each run creates and drops its own database; it never truncates a developer database.
func database(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL unset; PostgreSQL integration test skipped")
	}
	ctx := context.Background()
	admin, e := pgxpool.New(ctx, url)
	if e != nil {
		t.Fatal(e)
	}
	var b [8]byte
	_, _ = rand.Read(b[:])
	name := "support_test_" + hex.EncodeToString(b[:])
	if _, e = admin.Exec(ctx, "CREATE DATABASE "+name); e != nil {
		t.Fatal(e)
	}
	cfg, e := pgxpool.ParseConfig(url)
	if e != nil {
		t.Fatal(e)
	}
	cfg.ConnConfig.Database = name
	pool, e := pgxpool.NewWithConfig(ctx, cfg)
	if e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() { pool.Close(); _, _ = admin.Exec(ctx, "DROP DATABASE "+name+" WITH (FORCE)"); admin.Close() })
	files, e := filepath.Glob("../../db/migrations/*.up.sql")
	if e != nil {
		t.Fatal(e)
	}
	for _, f := range files {
		data, e := os.ReadFile(f)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = pool.Exec(ctx, string(data)); e != nil {
			t.Fatalf("%s: %v", f, e)
		}
	}
	// Verify the new schema can be rolled back and reapplied before loading fixtures.
	for _, f := range []string{"../../db/migrations/000130_message_details.down.sql", "../../db/migrations/000129_template_layout.down.sql", "../../db/migrations/000128_payment_alerts.down.sql", "../../db/migrations/000126_short_numbers.down.sql", "../../db/migrations/000125_media_video.down.sql", "../../db/migrations/000124_message_template_extra.down.sql", "../../db/migrations/000123_signup_display_phone.down.sql", "../../db/migrations/000122_pending_signups.down.sql", "../../db/migrations/000121_agent_visibility.down.sql", "../../db/migrations/000120_agent_availability.down.sql", "../../db/migrations/000119_coexistence_signup.down.sql", "../../db/migrations/000118_embedded_signup.down.sql", "../../db/migrations/000117_whatsapp_templates.down.sql", "../../db/migrations/000116_inbound_routing.down.sql", "../../db/migrations/000115_agent_performance.down.sql", "../../db/migrations/000012_onboarding.down.sql", "../../db/migrations/000011_remove_automations.down.sql", "../../db/migrations/000010_user_management.down.sql", "../../db/migrations/000008_quick_replies.down.sql", "../../db/migrations/000007_send_recovery.down.sql", "../../db/migrations/000006_template_parameters.down.sql", "../../db/migrations/000005_inbound_media.down.sql", "../../db/migrations/000004_support_mvp.down.sql", "../../db/migrations/000003_identity_completion.down.sql", "../../db/migrations/000003_identity_completion.up.sql", "../../db/migrations/000004_support_mvp.up.sql", "../../db/migrations/000005_inbound_media.up.sql", "../../db/migrations/000006_template_parameters.up.sql", "../../db/migrations/000007_send_recovery.up.sql", "../../db/migrations/000008_quick_replies.up.sql", "../../db/migrations/000010_user_management.up.sql", "../../db/migrations/000011_remove_automations.up.sql", "../../db/migrations/000012_onboarding.up.sql", "../../db/migrations/000115_agent_performance.up.sql", "../../db/migrations/000116_inbound_routing.up.sql", "../../db/migrations/000117_whatsapp_templates.up.sql", "../../db/migrations/000118_embedded_signup.up.sql", "../../db/migrations/000119_coexistence_signup.up.sql", "../../db/migrations/000120_agent_availability.up.sql", "../../db/migrations/000121_agent_visibility.up.sql", "../../db/migrations/000122_pending_signups.up.sql", "../../db/migrations/000123_signup_display_phone.up.sql", "../../db/migrations/000124_message_template_extra.up.sql", "../../db/migrations/000125_media_video.up.sql", "../../db/migrations/000126_short_numbers.up.sql", "../../db/migrations/000128_payment_alerts.up.sql", "../../db/migrations/000129_template_layout.up.sql", "../../db/migrations/000130_message_details.up.sql"} {
		data, e := os.ReadFile(f)
		if e != nil {
			t.Fatal(e)
		}
		if _, e = pool.Exec(ctx, string(data)); e != nil {
			t.Fatalf("rollback/reapply %s: %v", f, e)
		}
	}
	accounts = identity.NewStore(pool)
	return pool
}
func smtpCapture(t *testing.T) (string, chan string) {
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
				_ = c.SetDeadline(time.Now().Add(5 * time.Second))
				fmt.Fprint(c, "220 test SMTP\r\n")
				r := bufio.NewReader(c)
				data := false
				var b strings.Builder
				for {
					line, e := r.ReadString('\n')
					if e != nil {
						return
					}
					if data {
						if line == ".\r\n" {
							out <- b.String()
							data = false
							fmt.Fprint(c, "250 accepted\r\n")
						} else {
							b.WriteString(line)
						}
						continue
					}
					switch {
					case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
						fmt.Fprint(c, "250 test\r\n")
					case strings.HasPrefix(line, "DATA"):
						fmt.Fprint(c, "354 send\r\n")
						data = true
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

func capturedPlainText(t *testing.T, raw string) string {
	t.Helper()
	message, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	kind, params, err := mime.ParseMediaType(message.Header.Get("Content-Type"))
	if err != nil || kind != "multipart/alternative" {
		t.Fatalf("unexpected message content type %q: %v", kind, err)
	}
	part, err := multipart.NewReader(message.Body, params["boundary"]).NextPart()
	if err != nil {
		t.Fatal(err)
	}
	defer part.Close()
	kind, _, err = mime.ParseMediaType(part.Header.Get("Content-Type"))
	if err != nil || kind != "text/plain" {
		t.Fatalf("unexpected first part content type %q: %v", kind, err)
	}
	body, err := io.ReadAll(part)
	if err != nil {
		t.Fatal(err)
	}
	return string(body)
}

type testClient struct {
	t      *testing.T
	url    string
	cookie *http.Cookie
}

func (c *testClient) request(method, path string, body any, status int) []byte {
	c.t.Helper()
	var b []byte
	if body != nil {
		b, _ = json.Marshal(body)
	}
	r, _ := http.NewRequest(method, c.url+path, bytes.NewReader(b))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "http://localhost:3000")
	r.Header.Set("X-CSRF", "1")
	if c.cookie != nil {
		r.AddCookie(c.cookie)
	}
	res, e := http.DefaultClient.Do(r)
	if e != nil {
		c.t.Fatal(e)
	}
	defer res.Body.Close()
	v, _ := io.ReadAll(res.Body)
	if res.StatusCode != status {
		c.t.Fatalf("%s %s: got %d want %d: %s", method, path, res.StatusCode, status, v)
	}
	for _, cookie := range res.Cookies() {
		c.cookie = cookie
	}
	return v
}
func (c *testClient) register(email string) {
	c.t.Helper()
	if err := accounts.Register(context.Background(), email, "Qa7-correct-horse-battery-staple"); err != nil {
		c.t.Fatal(err)
	}
}
func (c *testClient) login(email string) {
	c.register(email)
	c.request("POST", "/api/v1/auth/login", map[string]string{"email": email, "password": "Qa7-correct-horse-battery-staple"}, 204)
}
func (c *testClient) workspace(name string) string {
	var out map[string]string
	json.Unmarshal(c.request("POST", "/api/v1/workspaces", map[string]string{"name": name}, 201), &out)
	return out["id"]
}
func eventually(t *testing.T, fn func() bool) {
	t.Helper()
	deadline := time.Now().Add(15 * time.Second)
	for time.Now().Before(deadline) {
		if fn() {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
	t.Fatal("condition not met within 15 seconds")
}
func TestLocalJourney(t *testing.T) {
	pool := database(t)
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	smtp, mails := smtpCapture(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	auth.Origin = "http://localhost:3000"
	auth.SMTP = smtp
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: auth.Origin, SMTP: smtp, Key: key, AppSecret: "secret", VerifyToken: "verify"}
	if e := s.Queue(ctx, true); e != nil {
		t.Fatal(e)
	}
	t.Cleanup(func() {
		stop, done := context.WithTimeout(context.Background(), 5*time.Second)
		defer done()
		s.Jobs.Stop(stop)
	})
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(auth.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("owner@example.test")
	owner.request("GET", "/api/v1/auth/session", nil, 200)
	wid := owner.workspace("First business")
	base := "/api/v1/workspaces/" + wid
	outsider := &testClient{t: t, url: server.URL}
	outsider.login("outside@example.test")
	other := outsider.workspace("Other business")
	outsider.request("GET", base+"/conversations", nil, 403)
	owner.request("GET", "/api/v1/workspaces/"+other+"/members", nil, 403)
	owner.request("PATCH", base, map[string]any{"business": "Support", "timezone": "Asia/Kolkata", "team_done": true}, 204)
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	agent := &testClient{t: t, url: server.URL}
	agent.login("agent@example.test")
	owner.request("POST", base+"/invitations", map[string]string{"email": "agent@example.test", "role": "agent"}, 201)
	var mail string
	select {
	case mail = <-mails:
	case <-time.After(time.Second):
		t.Fatal("invitation not mailed")
	}
	match := regexp.MustCompile(`invite=([A-Za-z0-9_-]+)`).FindStringSubmatch(capturedPlainText(t, mail))
	if len(match) != 2 {
		t.Fatal(mail)
	}
	agent.request("POST", "/api/v1/invitations/accept", map[string]string{"token": match[1]}, 200)
	agent.request("POST", "/api/v1/invitations/accept", map[string]string{"token": match[1]}, 400)
	agent.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 403)
	agent.request("POST", base+"/invitations", map[string]string{"email": "x@example.test", "role": "admin"}, 403)
	owner.request("POST", base+"/fake/inbound", map[string]string{"id": "event-0001", "phone": "919876543210", "name": "Customer", "body": "Hello"}, 202)
	var conv string
	eventually(t, func() bool {
		return pool.QueryRow(ctx, `SELECT id FROM conversations WHERE workspace_id=$1`, wid).Scan(&conv) == nil
	})
	eventually(t, func() bool {
		var n int
		pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='inbound'`, wid).Scan(&n)
		return n == 1
	})
	owner.request("POST", base+"/fake/inbound", map[string]string{"id": "event-0001", "phone": "919876543210", "name": "Customer", "body": "Hello"}, 202)
	time.Sleep(250 * time.Millisecond)
	var count int
	pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='inbound'`, wid).Scan(&count)
	if count != 1 {
		t.Fatalf("duplicate inbound: %d", count)
	}
	// Inbound processing no longer creates a bot reply or exposes handover state.
	if e := pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='outbound'`, wid).Scan(&count); e != nil || count != 0 {
		t.Fatalf("unexpected automated reply: count=%d err=%v", count, e)
	}
	var inboxDetail map[string]any
	if e := json.Unmarshal(owner.request("GET", base+"/conversations/"+conv, nil, 200), &inboxDetail); e != nil {
		t.Fatal(e)
	}
	if _, exists := inboxDetail["human"]; exists {
		t.Fatal("removed handover state exposed")
	}
	owner.request("PATCH", base+"/conversations/"+conv, map[string]any{"takeover": true}, 400)
	// An unassigned chat is invisible to agents, so the owner hands it over.
	// Routing assigns it only in working hours, so unassign to make this hold at any time.
	owner.request("PATCH", base+"/conversations/"+conv, map[string]string{"assigned_to": ""}, 204)
	agent.request("PATCH", base+"/conversations/"+conv, map[string]any{"read": true}, 404)
	var teammate map[string]string
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &teammate)
	owner.request("PATCH", base+"/conversations/"+conv, map[string]string{"assigned_to": teammate["id"]}, 204)
	agent.request("PATCH", base+"/conversations/"+conv, map[string]any{"tags": []string{"priority"}, "read": true}, 204)
	// Assignment history commits with the change, records both agents, and cannot
	// be created or read through another tenant. Read receipts cannot evict it.
	var ownerUser, agentUser, outsiderUser map[string]string
	json.Unmarshal(owner.request("GET", "/api/v1/auth/session", nil, 200), &ownerUser)
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &agentUser)
	json.Unmarshal(outsider.request("GET", "/api/v1/auth/session", nil, 200), &outsiderUser)
	conversationPath := base + "/conversations/" + conv
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": ownerUser["id"]}, 204)
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": agentUser["id"]}, 204)
	readActivity := func() []struct{ Action string } {
		var entries []struct{ Action string }
		if e := json.Unmarshal(owner.request("GET", conversationPath+"/audit?activity=true", nil, 200), &entries); e != nil {
			t.Fatal(e)
		}
		return entries
	}
	entries := readActivity()
	if len(entries) == 0 || entries[0].Action != `assignment {"actor":"owner@example.test","from":"owner@example.test","to":"agent@example.test"}` {
		t.Fatalf("missing reassignment history: %+v", entries)
	}
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": agentUser["id"]}, 204)
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": outsiderUser["id"]}, 400)
	outsider.request("PATCH", conversationPath, map[string]string{"assigned_to": outsiderUser["id"]}, 403)
	outsider.request("GET", conversationPath+"/audit?activity=true", nil, 403)
	outsider.request("GET", "/api/v1/workspaces/"+other+"/conversations/"+conv+"/audit?activity=true", nil, 404)
	owner.request("GET", conversationPath+"/audit?activity=invalid", nil, 400)
	if got := len(readActivity()); got != len(entries) {
		t.Fatalf("no-op or rejected assignment wrote activity: %d != %d", got, len(entries))
	}
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": ""}, 204)
	if got := readActivity()[0].Action; got != `assignment {"actor":"owner@example.test","from":"agent@example.test","to":""}` {
		t.Fatalf("unassignment history: %s", got)
	}
	owner.request("PATCH", conversationPath, map[string]string{"assigned_to": agentUser["id"]}, 204)
	if _, e := pool.Exec(ctx, `INSERT INTO audit(workspace_id,conversation_id,action) SELECT $1,$2,'conversation {"read":true}' FROM generate_series(1,110)`, wid, conv); e != nil {
		t.Fatal(e)
	}
	if got := len(readActivity()); got != len(entries)+2 {
		t.Fatalf("read receipts displaced assignment history: %d", got)
	}
	for _, tc := range []struct{ body, state string }{{"Thanks for reaching out", "read"}, {"[retry] transient test", "read"}, {"[fail] provider rejection", "failed"}} {
		key := "client-" + tc.state + tc.body
		var out map[string]string
		json.Unmarshal(agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]any{"body": tc.body, "client_key": key}, 201), &out)
		agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]any{"body": tc.body, "client_key": key}, 200)
		eventually(t, func() bool {
			var state string
			pool.QueryRow(ctx, `SELECT state FROM messages WHERE id=$1`, out["id"]).Scan(&state)
			return state == tc.state
		})
	}
	agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]any{"body": "Internal note", "note": true, "client_key": "note-0001"}, 201)
	// A client that lost the response finds its message by this key.
	var keyed []struct {
		Direction string  `json:"direction"`
		ClientKey *string `json:"client_key"`
	}
	json.Unmarshal(agent.request("GET", base+"/conversations/"+conv+"/messages", nil, 200), &keyed)
	if len(keyed) == 0 || keyed[0].ClientKey == nil || *keyed[0].ClientKey != "note-0001" {
		t.Fatal("latest message does not carry its client_key", keyed)
	}
	for _, m := range keyed {
		if (m.Direction == "inbound") != (m.ClientKey == nil) {
			t.Fatal("client_key belongs to messages sent from Relay only", keyed)
		}
	}
	agent.request("PATCH", base+"/conversations/"+conv, map[string]any{"status": "closed"}, 204)
	var detail map[string]any
	json.Unmarshal(agent.request("GET", base+"/conversations/"+conv, nil, 200), &detail)
	if detail["status"] != "closed" {
		t.Fatal("closed detail missing", detail)
	}
	outsider.request("GET", base+"/conversations/"+conv, nil, 403)
	outsider.request("GET", "/api/v1/workspaces/"+other+"/conversations/"+conv, nil, 404)
	agent.request("GET", base+"/conversations/not-a-uuid", nil, 404)
	agent.request("PATCH", base+"/conversations/"+conv, map[string]any{"status": "open"}, 204)
	outsider.request("GET", "/api/v1/workspaces/"+other+"/conversations/"+conv+"/messages", nil, 404)
	pool.Exec(ctx, `UPDATE conversations SET last_inbound=now()-interval '25 hours' WHERE id=$1`, conv)
	agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]string{"body": "Too late", "client_key": "late-0001"}, 409)
	agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]string{"template": "unapproved", "language": "en_US", "client_key": "unapproved-0001"}, 409)
	var templateOut map[string]string
	json.Unmarshal(agent.request("POST", base+"/conversations/"+conv+"/messages", map[string]string{"template": "hello_world", "language": "en_US", "client_key": "approved-0001"}, 201), &templateOut)
	eventually(t, func() bool {
		var state string
		pool.QueryRow(ctx, `SELECT state FROM messages WHERE id=$1`, templateOut["id"]).Scan(&state)
		return state == "read"
	})
	// Cursor pages and cross-workspace media access must remain isolated.
	var page1, page2 []map[string]any
	json.Unmarshal(owner.request("GET", base+"/conversations/"+conv+"/messages?limit=1", nil, 200), &page1)
	json.Unmarshal(owner.request("GET", base+"/conversations/"+conv+"/messages?limit=1&before="+page1[0]["id"].(string), nil, 200), &page2)
	if len(page2) != 1 || page2[0]["id"] == page1[0]["id"] {
		t.Fatal("history cursor did not advance")
	}
	mediaID := "00000000-0000-0000-0000-000000000099"
	if _, e := pool.Exec(ctx, `INSERT INTO media(id,workspace_id,content_type,data) VALUES($1,$2,'application/pdf',$3)`, mediaID, wid, []byte("%PDF-1.4\nexample")); e != nil {
		t.Fatal(e)
	}
	owner.request("GET", base+"/media/"+mediaID, nil, 200)
	outsider.request("GET", "/api/v1/workspaces/"+other+"/media/"+mediaID, nil, 404)
	outsider.request("POST", "/api/v1/workspaces/"+other+"/conversations/"+conv+"/messages", map[string]string{"body": "cross tenant", "client_key": "cross-0001"}, 404)
	// Revocation, expiry, password reset single-use and session invalidation.
	old := agent.cookie
	hash := identity.HashSessionToken(old.Value)
	pool.Exec(ctx, `UPDATE sessions SET expires_at=now()-interval '1 second' WHERE token_hash=$1`, hash[:])
	agent.request("GET", "/api/v1/auth/session", nil, 401)
	agent.request("POST", "/api/v1/auth/login", map[string]string{"email": "agent@example.test", "password": "Qa7-correct-horse-battery-staple"}, 204)
	agent.request("POST", "/api/v1/auth/password-reset", map[string]string{"email": "agent@example.test"}, 202)
	select {
	case mail = <-mails:
	case <-time.After(time.Second):
		t.Fatal("reset not mailed")
	}
	match = regexp.MustCompile(`reset=([A-Za-z0-9_-]+)`).FindStringSubmatch(capturedPlainText(t, mail))
	if len(match) != 2 {
		t.Fatal(mail)
	}
	saved := agent.cookie
	agent.request("POST", "/api/v1/auth/password-reset/confirm", map[string]string{"token": match[1], "password": "Qa7-new-correct-horse-staple"}, 204)
	agent.cookie = saved
	agent.request("GET", "/api/v1/auth/session", nil, 401)
	agent.request("POST", "/api/v1/auth/password-reset/confirm", map[string]string{"token": match[1], "password": "Qa7-new-correct-horse-staple"}, 400)
	agent.request("POST", "/api/v1/auth/login", map[string]string{"email": "agent@example.test", "password": "Qa7-new-correct-horse-staple"}, 204)
	saved = agent.cookie
	agent.request("POST", "/api/v1/auth/logout", map[string]any{}, 204)
	agent.cookie = saved
	agent.request("GET", "/api/v1/auth/session", nil, 401)
	// Invalid webhook signatures are rejected before persistence.
	req, _ := http.NewRequest("POST", server.URL+"/webhooks/meta", strings.NewReader(`{}`))
	res, e := http.DefaultClient.Do(req)
	if e != nil {
		t.Fatal(e)
	}
	res.Body.Close()
	if res.StatusCode != 401 {
		t.Fatal(res.StatusCode)
	}
	// A valid signed event is durably accepted while workers are stopped, then
	// processed exactly once after a new River client starts (process restart).
	if e = s.Jobs.Stop(ctx); e != nil {
		t.Fatal(e)
	}
	if e = s.Queue(ctx, false); e != nil {
		t.Fatal(e)
	}
	body := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "fake-" + wid}, "messages": []any{map[string]any{"id": "signed-restart-event", "from": "919000000001", "type": "text", "text": map[string]string{"body": "hello after restart"}}}})
	mac := hmac.New(sha256.New, []byte(s.AppSecret))
	mac.Write(body)
	for i := 0; i < 2; i++ {
		req, _ = http.NewRequest("POST", server.URL+"/webhooks/meta", bytes.NewReader(body))
		req.Header.Set("X-Hub-Signature-256", "sha256="+hex.EncodeToString(mac.Sum(nil)))
		res, e = http.DefaultClient.Do(req)
		if e != nil {
			t.Fatal(e)
		}
		res.Body.Close()
		if res.StatusCode != 200 {
			t.Fatal(res.StatusCode)
		}
	}
	pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE provider_id='signed-restart-event'`).Scan(&count)
	if count != 0 {
		t.Fatal("insert-only queue processed before restart")
	}
	if e = s.Queue(ctx, true); e != nil {
		t.Fatal(e)
	}
	eventually(t, func() bool {
		pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE provider_id='signed-restart-event'`).Scan(&count)
		return count == 1
	})
	// SSE sends an initial revision and closes after session revocation.
	streamCtx, streamCancel := context.WithTimeout(ctx, 3*time.Second)
	defer streamCancel()
	streamReq, _ := http.NewRequestWithContext(streamCtx, "GET", server.URL+base+"/events", nil)
	streamReq.AddCookie(owner.cookie)
	stream, e := http.DefaultClient.Do(streamReq)
	if e != nil {
		t.Fatal(e)
	}
	if stream.StatusCode != 200 {
		t.Fatal(stream.StatusCode)
	}
	ownerHash := identity.HashSessionToken(owner.cookie.Value)
	if _, e = pool.Exec(ctx, `DELETE FROM sessions WHERE token_hash=$1`, ownerHash[:]); e != nil {
		t.Fatal(e)
	}
	streamBody, e := io.ReadAll(stream.Body)
	stream.Body.Close()
	if e != nil || !strings.Contains(string(streamBody), "revision") {
		t.Fatal("SSE revocation or initial refetch event", e)
	}
}
