package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

// An invited account reaches nothing until it accepts, then only that workspace.
func TestInviteSignupTenantIsolation(t *testing.T) {
	pool := database(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local, auth.Origin = true, "http://localhost:3000"
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: auth.Origin}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(auth.Origin, mux))
	defer server.Close()

	owner := &testClient{t: t, url: server.URL}
	owner.login("isolation-owner@example.test")
	invited := owner.workspace("Invited")
	other := owner.workspace("Other")

	token, hash, _ := identity.NewSessionToken()
	if _, e := pool.Exec(context.Background(), "INSERT INTO invitations(token_hash,workspace_id,email,role,expires_at) VALUES($1,$2,'isolation-agent@example.test','agent',now()+interval '1 hour')", hash[:], invited); e != nil {
		t.Fatal(e)
	}
	agent := &testClient{t: t, url: server.URL}
	agent.request("GET", "/api/v1/workspaces", nil, 401)
	agent.request("POST", "/api/v1/auth/signup/invite", map[string]string{"token": token, "password": "Qa7-correct-horse-battery-staple"}, 204)
	list := func() (out []struct{ ID string }) {
		if e := json.Unmarshal(agent.request("GET", "/api/v1/workspaces", nil, 200), &out); e != nil {
			t.Fatal(e)
		}
		return out
	}
	if got := list(); len(got) != 0 {
		t.Fatal("workspace access before acceptance", got)
	}
	agent.request("POST", "/api/v1/invitations/accept", map[string]string{"token": token}, 200)
	if got := list(); len(got) != 1 || got[0].ID != invited || got[0].ID == other {
		t.Fatal(got)
	}
}
