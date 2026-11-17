package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestQuickReplyValidation(t *testing.T) {
	cases := []struct {
		name, body, media string
		valid             bool
	}{
		{" Welcome ", "Hello {{name}}", "", true},
		{"Document", "", "00000000-0000-0000-0000-000000000001", true},
		{"", "Hello", "", false}, {"/welcome", "Hello", "", false},
		{"two\nlines", "Hello", "", false}, {strings.Repeat("a", 121), "Hello", "", false},
		{"Empty", "  ", "", false}, {"Long", strings.Repeat("é", 2049), "", false},
		{"NUL", "hi\x00", "", false}, {"Invalid attachment", "hi", "bad", false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			in := quickReplyInput{Name: tc.name, Body: tc.body, MediaID: tc.media}
			if got := in.validate() == ""; got != tc.valid {
				t.Fatalf("valid=%v want %v", got, tc.valid)
			}
		})
	}
}

func TestQuickRepliesPersistencePermissionsAndIsolation(t *testing.T) {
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
	owner.login("quick-owner@example.test")
	wid := owner.workspace("Quick replies")
	other := owner.workspace("Other replies")
	base := "/api/v1/workspaces/" + wid + "/quick-replies"
	foreign := "/api/v1/workspaces/" + other + "/quick-replies"
	input := map[string]string{"name": "Welcome", "body": "Hello {{name}}"}
	var created map[string]string
	json.Unmarshal(owner.request("POST", base, input, 201), &created)
	id := created["id"]
	owner.request("POST", base, map[string]string{"name": "welcome", "body": "Duplicate"}, 409)
	owner.request("POST", base, map[string]string{"name": "Blank"}, 400)
	owner.request("POST", base, map[string]string{"name": "Bad", "body": strings.Repeat("x", 4097)}, 400)
	var rows []struct {
		ID, Name, Body string
		UseCount       int `json:"use_count"`
	}
	json.Unmarshal(owner.request("GET", base, nil, 200), &rows)
	if len(rows) != 1 || rows[0].Body != "Hello {{name}}" {
		t.Fatalf("persisted replies: %+v", rows)
	}
	owner.request("POST", base+"/"+id+"/use", nil, 204)
	json.Unmarshal(owner.request("GET", base, nil, 200), &rows)
	if rows[0].UseCount != 1 {
		t.Fatalf("usage not persisted: %+v", rows)
	}
	if got := string(owner.request("GET", foreign, nil, 200)); strings.TrimSpace(got) != "[]" {
		t.Fatalf("tenant data leaked: %s", got)
	}
	for _, method := range []string{"PUT", "DELETE", "POST"} {
		path := foreign + "/" + id
		if method == "POST" {
			path += "/use"
		}
		owner.request(method, path, input, 404)
	}
	// A media foreign key and the API must both reject foreign workspace attachments.
	var media string
	if err := pool.QueryRow(ctx, `INSERT INTO media(workspace_id,content_type,data) VALUES($1,'application/pdf','pdf') RETURNING id`, other).Scan(&media); err != nil {
		t.Fatal(err)
	}
	owner.request("POST", base, map[string]string{"name": "Foreign file", "media_id": media}, 400)
	if _, err := pool.Exec(ctx, `INSERT INTO quick_replies(workspace_id,name,media_id) VALUES($1,'Forbidden',$2)`, wid, media); err == nil {
		t.Fatal("foreign media accepted by database")
	}
	var localMedia string
	if err := pool.QueryRow(ctx, `INSERT INTO media(workspace_id,content_type,data) VALUES($1,'application/pdf','pdf') RETURNING id`, wid).Scan(&localMedia); err != nil {
		t.Fatal(err)
	}
	owner.request("PUT", base+"/"+id, map[string]string{"name": "Updated", "body": "Updated response", "media_id": localMedia}, 200)
	// A second connection sees the saved edit, including attachment metadata.
	second := &testClient{t: t, url: server.URL, cookie: owner.cookie}
	var saved []map[string]any
	json.Unmarshal(second.request("GET", base, nil, 200), &saved)
	if saved[0]["name"] != "Updated" || saved[0]["media_id"] != localMedia || saved[0]["content_type"] != "application/pdf" {
		t.Fatalf("edit not persisted: %+v", saved)
	}
	agent := &testClient{t: t, url: server.URL}
	agent.login("quick-agent@example.test")
	var user map[string]string
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'agent')`, wid, user["id"], user["email"]); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", base, nil, 200)
	agent.request("POST", base+"/"+id+"/use", nil, 204)
	agent.request("POST", base, input, 403)
	agent.request("PUT", base+"/"+id, input, 403)
	agent.request("DELETE", base+"/"+id, nil, 403)
	agent.request("GET", foreign, nil, 403)
	anonymous := &testClient{t: t, url: server.URL}
	anonymous.request("GET", base, nil, 401)
	owner.request("DELETE", base+"/"+id, nil, 204)
	owner.request("DELETE", base+"/"+id, nil, 404)
	owner.request("POST", base+"/"+id+"/use", nil, 404)
	if got := string(owner.request("GET", base, nil, 200)); strings.TrimSpace(got) != "[]" {
		t.Fatalf("delete not persisted: %s", got)
	}
}
