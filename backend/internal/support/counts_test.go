package support

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestInboxCounts(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000"}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("counts-owner@example.test")
	wid := owner.workspace("Counts")
	other := owner.workspace("Other counts")
	base := "/api/v1/workspaces/" + wid
	agent := &testClient{t: t, url: server.URL}
	agent.login("counts-agent@example.test")
	var user identity.User
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'agent')`, wid, user.ID, user.Email)
	exec(`INSERT INTO team_members SELECT workspace_id,id,$2 FROM teams WHERE workspace_id=$1 AND is_default ON CONFLICT DO NOTHING`, wid, user.ID)
	add := func(workspace string, n, unread int, status string, assignee any) {
		t.Helper()
		for i := range n {
			exec(`WITH p AS (INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$2) RETURNING id)
				INSERT INTO conversations(workspace_id,contact_id,last_inbound,status,unread,assigned_to)
				SELECT $1,id,now(),$3,$4,$5::uuid FROM p`, workspace, fmt.Sprintf("%s-%d-%d", status, unread, i), status, unread, assignee)
		}
	}
	add(wid, 58, 0, "open", nil)
	add(wid, 1, 4, "open", user.ID)
	add(wid, 1, 0, "closed", user.ID)
	add(other, 3, 9, "open", nil)
	counts := func(client *testClient, query string) inboxCounts {
		t.Helper()
		var c inboxCounts
		json.Unmarshal(client.request("GET", base+"/conversations/counts"+query, nil, 200), &c)
		return c
	}
	if got := counts(owner, ""); got != (inboxCounts{All: 60, Open: 59, Unread: 1, Closed: 1, Badge: 0}) {
		t.Fatalf("owner all: %+v", got)
	}
	if got := counts(owner, "?assigned=unassigned"); got.All != 58 || got.Badge != 0 {
		t.Fatalf("owner unassigned: %+v", got)
	}
	if got := counts(agent, "?assigned=me"); got != (inboxCounts{All: 2, Open: 1, Unread: 1, Closed: 1, Badge: 4}) {
		t.Fatalf("agent: %+v", got)
	}
	// The owner's badge leaves out chats a teammate holds.
	exec(`UPDATE conversations SET unread=7 WHERE workspace_id=$1 AND assigned_to IS NULL AND id=(SELECT id FROM conversations WHERE workspace_id=$1 AND assigned_to IS NULL LIMIT 1)`, wid)
	if got := counts(owner, ""); got.Badge != 7 || got.Unread != 2 {
		t.Fatalf("owner badge: %+v", got)
	}
	var list []struct{ Unread int }
	json.Unmarshal(owner.request("GET", base+"/conversations?unread=true&limit=50", nil, 200), &list)
	if len(list) != 2 {
		t.Fatalf("unread filter: %+v", list)
	}
	owner.request("GET", base+"/conversations/counts?assigned=nobody", nil, 400)
}
