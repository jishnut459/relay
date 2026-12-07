package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestRoutablePhone(t *testing.T) {
	for display, want := range map[string]string{"+1 (202) 555-0123": "12025550123", "fake-123": "", "123": "", "0123456789": "", "1234567?x=1": "", "": "", "1234567890123456": ""} {
		if got := routablePhone(display); got != want {
			t.Fatalf("%q: got %q want %q", display, got, want)
		}
	}
}

func TestLocalSetupNeverCallsMeta(t *testing.T) {
	s := &Server{Local: true, GraphVersion: "v24.0", HTTPClient: &http.Client{Transport: transportFunc(func(*http.Request) (*http.Response, error) {
		t.Fatal("local simulation attempted a provider request")
		return nil, nil
	})}}
	var out any
	if err := s.graph(context.Background(), "POST", "123/messages", "test-token", []byte(`{}`), "application/json", &out); err == nil {
		t.Fatal("local mode allowed a provider request")
	}
}

func TestOnboardingEvidencePersistenceAndIsolation(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Local: true, Key: key}
	if err := s.Queue(ctx, true); err != nil {
		t.Fatal(err)
	}
	defer func() { stop, cancel := context.WithTimeout(ctx, 5*time.Second); defer cancel(); s.Jobs.Stop(stop) }()
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect("http://localhost:3000", mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("owner@example.test")
	wid := owner.workspace("Guided support")
	base := "/api/v1/workspaces/" + wid
	progress := func() onboardingProgress {
		var p onboardingProgress
		if err := json.Unmarshal(owner.request("GET", base+"/onboarding", nil, 200), &p); err != nil {
			t.Fatal(err)
		}
		return p
	}
	if p := progress(); p.AccountConnected || p.FirstMessageReceived || p.FirstReplyDelivered || p.BusinessSaved || !p.Local {
		t.Fatal(p)
	}
	owner.request("PUT", base+"/onboarding", map[string]string{"connection_path": "unknown"}, 400)
	owner.request("PUT", base+"/onboarding", map[string]string{"connection_path": "business_app"}, 204)
	owner.request("PATCH", base, map[string]any{"business": "Support", "timezone": "invalid"}, 400)
	owner.request("PATCH", base, map[string]any{"business": "Support", "timezone": "Asia/Kolkata"}, 204)
	if p := progress(); !p.BusinessSaved || p.ConnectionPath != "business_app" {
		t.Fatal("profile save lost path", p)
	}
	owner.request("PUT", base+"/onboarding", map[string]string{"connection_path": "dedicated"}, 204)
	owner.request("PUT", base+"/connection", map[string]string{"mode": "live"}, 409)
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	if p := progress(); !p.AccountConnected || p.FirstMessageReceived || p.FirstReplyDelivered || p.ContactURL != "" {
		t.Fatal(p)
	}
	input := map[string]string{"id": "first-inbound-123", "phone": "12025550123", "name": "Customer", "body": "Hello"}
	owner.request("POST", base+"/fake/inbound", input, 202)
	eventually(t, func() bool { return progress().FirstMessageReceived })
	conv := progress().ConversationID
	owner.request("POST", base+"/fake/inbound", input, 202)
	// Repeated reads and login never create another inbound event or send.
	owner.request("POST", "/api/v1/auth/logout", nil, 204)
	owner.request("POST", "/api/v1/auth/login", map[string]string{"email": "owner@example.test", "password": "Qa7-correct-horse-battery-staple"}, 204)
	if p := progress(); p.ConversationID != conv || p.ConnectionPath != "dedicated" || p.FirstReplyDelivered {
		t.Fatal(p)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,state,body,connection_mode,connection_phone_id)
		SELECT $1,$2,'outbound','delivered','Automatic fallback',mode,phone_id FROM connections WHERE workspace_id=$1`, wid, conv); err != nil {
		t.Fatal(err)
	}
	if p := progress(); p.FirstReplyDelivered || p.ReplyState != "" {
		t.Fatal("automated fallback counted as a human reply", p)
	}
	send := func(key, body string) {
		owner.request("POST", base+"/conversations/"+conv+"/messages", map[string]any{"body": body, "client_key": key}, 201)
	}
	send("failed-reply-123", "[fail]")
	eventually(t, func() bool { return progress().ReplyState == "failed" })
	if progress().FirstReplyDelivered {
		t.Fatal("failure counted as delivery")
	}
	send("uncertain-reply-123", "[uncertain]")
	eventually(t, func() bool { return progress().ReplyState == "uncertain" })
	if progress().FirstReplyDelivered {
		t.Fatal("uncertainty counted as delivery")
	}
	var uncertain string
	if err := pool.QueryRow(ctx, `SELECT id FROM messages WHERE workspace_id=$1 AND state='uncertain'`, wid).Scan(&uncertain); err != nil {
		t.Fatal(err)
	}
	owner.request("POST", base+"/conversations/"+conv+"/messages/"+uncertain+"/resolve", map[string]any{"outcome": "received", "confirmed": true}, 204)
	if p := progress(); p.ReplyState != "confirmed" || p.FirstReplyDelivered {
		t.Fatal("human confirmation is not a receipt", p)
	}
	send("delivered-reply-123", "Hello back")
	eventually(t, func() bool { return progress().FirstReplyDelivered })
	if p := progress(); p.Mode != "fake" || p.ContactURL != "" {
		t.Fatal(p)
	}
	var count int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='inbound'`, wid).Scan(&count); err != nil || count != 1 {
		t.Fatal("replayed inbound", count, err)
	}
	other := owner.workspace("Second workspace")
	var blank onboardingProgress
	json.Unmarshal(owner.request("GET", "/api/v1/workspaces/"+other+"/onboarding", nil, 200), &blank)
	if blank.BusinessSaved || blank.ConnectionPath != "" || blank.FirstReplyDelivered || blank.ConversationID != "" {
		t.Fatal("cross-workspace progress", blank)
	}
	outsider := &testClient{t: t, url: server.URL}
	outsider.login("outside@example.test")
	outsider.request("GET", base+"/onboarding", nil, 403)
	outsider.request("PUT", base+"/onboarding", map[string]string{"connection_path": "api_provider"}, 403)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role,assigned_only) SELECT $1,id,email,'agent',true FROM users WHERE email='outside@example.test'`, wid); err != nil {
		t.Fatal(err)
	}
	outsider.request("GET", base+"/onboarding", nil, 403)
	outsider.request("PUT", base+"/onboarding", map[string]string{"connection_path": "api_provider"}, 403)
	outsider.request("GET", base+"/conversations/"+conv, nil, 404)
	(&testClient{t: t, url: server.URL}).request("GET", base+"/onboarding", nil, 401)
	// A new real connection cannot inherit simulation or unattributed history.
	s.Local = false
	if _, err := pool.Exec(ctx, `UPDATE connections SET mode='live',phone_id='987654321',display_phone='+1 (202) 555-0199' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if p := progress(); !p.AccountConnected || p.FirstMessageReceived || p.FirstReplyDelivered || p.ContactURL != "https://wa.me/12025550199" {
		t.Fatal("fake evidence certified live", p)
	}
	if _, err := pool.Exec(ctx, `UPDATE messages SET connection_mode='',connection_phone_id='' WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if progress().FirstMessageReceived {
		t.Fatal("unattributed history certified live")
	}
	// Attribute the fixture to the real number to check accepted-vs-delivered rules.
	if _, err := pool.Exec(ctx, `UPDATE messages SET connection_mode='live',connection_phone_id='987654321',state=CASE WHEN direction='outbound' THEN 'sent' ELSE state END WHERE workspace_id=$1`, wid); err != nil {
		t.Fatal(err)
	}
	if p := progress(); !p.FirstMessageReceived || p.FirstReplyDelivered {
		t.Fatal("provider acceptance certified delivery", p)
	}
	if _, err := pool.Exec(ctx, `UPDATE messages SET state='read' WHERE workspace_id=$1 AND client_key='delivered-reply-123'`, wid); err != nil {
		t.Fatal(err)
	}
	if !progress().FirstReplyDelivered {
		t.Fatal("read receipt not counted")
	}
	owner.request("DELETE", base+"/connection", nil, 204)
	if progress().AccountConnected {
		t.Fatal("disconnect remained connected")
	}
}
