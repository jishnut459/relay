package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestConversationsFollowMessageOrder(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000", Key: key}
	if err := s.Queue(ctx, false); err != nil {
		t.Fatal(err)
	}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("ordering-owner@example.test")
	wid := owner.workspace("Message ordering")
	other := owner.workspace("Other ordering")
	base := "/api/v1/workspaces/" + wid
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	createConversation := func(workspace, phone, name string) string {
		t.Helper()
		var contact, conversation string
		if err := pool.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$3) RETURNING id`, workspace, phone, name).Scan(&contact); err != nil {
			t.Fatal(err)
		}
		if err := pool.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id,last_inbound) VALUES($1,$2,now()) RETURNING id`, workspace, contact).Scan(&conversation); err != nil {
			t.Fatal(err)
		}
		return conversation
	}
	first := createConversation(wid, "919876543210", "First")
	second := createConversation(wid, "919876543211", "Second")
	foreign := createConversation(other, "919876543212", "Foreign")
	addMessage := func(workspace, conversation, body string) {
		t.Helper()
		// Equal timestamps deliberately exercise the arrival-position tie breaker.
		if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body,created_at) VALUES($1,$2,'inbound',$3,'2026-01-01T10:00:00Z')`, workspace, conversation, body); err != nil {
			t.Fatal(err)
		}
	}
	addMessage(wid, first, "First inbound")
	addMessage(wid, second, "Second inbound")
	addMessage(other, foreign, "Foreign inbound")
	type row struct {
		ID, Preview   string
		LastMessageAt string `json:"last_message_at"`
	}
	list := func(query string) []row {
		t.Helper()
		var rows []row
		if err := json.Unmarshal(owner.request("GET", base+"/conversations"+query, nil, 200), &rows); err != nil {
			t.Fatal(err)
		}
		return rows
	}
	assertOrder := func(want ...string) {
		t.Helper()
		rows := list("")
		if len(rows) != len(want) {
			t.Fatalf("conversation count: %+v", rows)
		}
		for i, id := range want {
			if rows[i].ID != id {
				t.Fatalf("order[%d]: %s != %s", i, rows[i].ID, id)
			}
		}
	}
	assertOrder(second, first)
	before := list("")[1]
	var user map[string]string
	json.Unmarshal(owner.request("GET", "/api/v1/auth/session", nil, 200), &user)
	firstPath := base + "/conversations/" + first
	for _, update := range []map[string]any{{"read": true}, {"tags": []string{"priority"}}, {"assigned_to": user["id"]}, {"status": "closed"}, {"status": "open"}} {
		owner.request("PATCH", firstPath, update, 204)
		assertOrder(second, first)
	}
	if after := list("")[1]; after.Preview != before.Preview || after.LastMessageAt != before.LastMessageAt {
		t.Fatalf("metadata changed last message: %+v -> %+v", before, after)
	}
	owner.request("POST", firstPath+"/messages", map[string]any{"body": "First reply", "client_key": "ordering-reply-1"}, 201)
	assertOrder(first, second)
	secondPath := base + "/conversations/" + second
	owner.request("POST", secondPath+"/messages", map[string]any{"body": "Private note", "note": true, "client_key": "ordering-note-1"}, 201)
	assertOrder(first, second)
	if got := list("")[1].Preview; got != "Second inbound" {
		t.Fatalf("private note became preview: %q", got)
	}
	var sends int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM river_job WHERE kind = 'support_send'`).Scan(&sends); err != nil {
		t.Fatal(err)
	}
	if sends != 1 {
		t.Fatalf("expected one WhatsApp send for the reply only, got %d", sends)
	}
	if _, err := pool.Exec(ctx, `UPDATE messages SET state='read' WHERE workspace_id=$1 AND conversation_id=$2 AND direction='outbound'`, wid, first); err != nil {
		t.Fatal(err)
	}
	assertOrder(first, second)
	addMessage(wid, second, "Newest customer message")
	assertOrder(second, first)
	pageOne := list("?limit=1")
	pageTwo := list("?limit=1&before=" + pageOne[0].ID)
	if len(pageOne) != 1 || len(pageTwo) != 1 || pageOne[0].ID != second || pageTwo[0].ID != first {
		t.Fatalf("message-order pagination: %+v, %+v", pageOne, pageTwo)
	}
	if got := list("?before=" + foreign); len(got) != 0 {
		t.Fatalf("foreign cursor leaked conversations: %+v", got)
	}
	var detail row
	json.Unmarshal(owner.request("GET", secondPath, nil, 200), &detail)
	if detail.Preview != "Newest customer message" || detail.LastMessageAt != list("")[0].LastMessageAt {
		t.Fatalf("detail differs from list: %+v", detail)
	}
	outsider := &testClient{t: t, url: server.URL}
	outsider.login("ordering-outsider@example.test")
	outsider.request("GET", base+"/conversations", nil, 403)
}
