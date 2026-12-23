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

func TestContactInsights(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key := make([]byte, 32)
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000", Key: key}
	if err := s.Queue(ctx, true); err != nil {
		t.Fatal(err)
	}
	defer s.Jobs.Stop(ctx)
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("insight-owner@example.test")
	wid := owner.workspace("Insights")
	base := "/api/v1/workspaces/" + wid
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	inbound := func(id string) {
		owner.request("POST", base+"/fake/inbound", map[string]string{"id": id, "phone": "919876500001", "name": "Regular", "body": "Hello"}, 202)
	}
	inbound("insight-1")
	var chat string
	eventually(t, func() bool {
		return pool.QueryRow(ctx, `SELECT id FROM conversations WHERE workspace_id=$1`, wid).Scan(&chat) == nil
	})
	path := base + "/conversations/" + chat
	read := func() (out struct {
		Since        *time.Time `json:"since"`
		Times        int        `json:"times"`
		Resolved     int        `json:"resolved"`
		ReplySeconds *float64   `json:"reply_seconds"`
		LastHelped   *struct {
			Name string `json:"name"`
		} `json:"last_helped"`
	}) {
		t.Helper()
		if err := json.Unmarshal(owner.request("GET", path+"/insights", nil, 200), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	// Nothing has happened yet beyond the first message.
	if got := read(); got.Since == nil || got.Times != 1 || got.Resolved != 0 || got.ReplySeconds != nil || got.LastHelped != nil {
		t.Fatalf("new customer: %+v", got)
	}
	owner.request("POST", path+"/messages", map[string]string{"body": "Hi", "client_key": "insight-reply"}, 201)
	eventually(t, func() bool { return read().LastHelped != nil })
	owner.request("PATCH", path, map[string]string{"status": "closed"}, 204)
	inbound("insight-2")
	eventually(t, func() bool { return read().Times == 2 })
	got := read()
	if got.Resolved != 1 || got.ReplySeconds == nil || *got.ReplySeconds < 0 || got.LastHelped.Name != "insight-owner@example.test" {
		t.Fatalf("returning customer: %+v", got)
	}
	// Someone who cannot see the chat cannot read about it.
	agent := &testClient{t: t, url: server.URL}
	agent.login("insight-agent@example.test")
	var user identity.User
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'agent')`, wid, user.ID, user.Email); err != nil {
		t.Fatal(err)
	}
	owner.request("PATCH", path, map[string]any{"assigned_to": nil}, 204)
	if _, err := pool.Exec(ctx, `UPDATE conversations SET assigned_to=NULL WHERE id=$1`, chat); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", path+"/insights", nil, 404)
}
