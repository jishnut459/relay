package support

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestAgentHoursAndLimit(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	smtp, _ := smtpCapture(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000", SMTP: smtp}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("limit-owner@example.test")
	wid := owner.workspace("Limit")
	other := owner.workspace("Elsewhere")
	base := "/api/v1/workspaces/" + wid
	invite := func(email, role string, hours any, status int) string {
		t.Helper()
		in := map[string]any{"email": email, "role": role}
		if hours != "absent" {
			in["work_hours"] = hours
		}
		var out map[string]string
		json.Unmarshal(owner.request("POST", base+"/invitations", in, status), &out)
		return out["id"]
	}
	stored := func(email string) string {
		t.Helper()
		var v string
		if err := pool.QueryRow(ctx, `SELECT coalesce(work_hours::text,'always') FROM invitations WHERE email=$1`, email).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}

	invite("default@example.test", "agent", "absent", 201)
	if got := stored("default@example.test"); strings.Count(got, "540") != 6 {
		t.Fatal("default hours", got)
	}
	invite("always@example.test", "agent", nil, 201)
	invite("boss@example.test", "admin", defaultHours(), 201)
	if stored("always@example.test") != "always" || stored("boss@example.test") != "always" {
		t.Fatal("always-available agents and admins have no hours")
	}
	invite("none@example.test", "agent", []routingWindow{}, 400)
	invite("backward@example.test", "agent", []routingWindow{{1, 600, 600}}, 400)

	// Two places are used. Fill to nine, then race for the last one.
	for i := range 7 {
		invite(fmt.Sprintf("fill-%d@example.test", i), "agent", "absent", 201)
	}
	results := make(chan int, 2)
	for _, email := range []string{"race-a@example.test", "race-b@example.test"} {
		go func() {
			results <- postStatus(owner, base+"/invitations", map[string]any{"email": email, "role": "agent"})
		}()
	}
	a, b := <-results, <-results
	if a+b != 201+409 {
		t.Fatal("exactly one invite should win", a, b)
	}
	invite("over@example.test", "agent", "absent", 409)
	invite("admin-is-free@example.test", "admin", "absent", 201)
	owner.request("POST", "/api/v1/workspaces/"+other+"/invitations", map[string]any{"email": "over@example.test", "role": "agent"}, 201)

	// A pending invitation already holds its place; an expired one does not.
	id := func(email string) string {
		var v string
		pool.QueryRow(ctx, `SELECT id FROM invitations WHERE workspace_id=$1 AND email=$2`, wid, email).Scan(&v)
		return v
	}
	owner.request("POST", base+"/invitations/"+id("fill-0@example.test")+"/resend", map[string]string{}, 204)
	if _, err := pool.Exec(ctx, `UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1`, id("fill-1@example.test")); err != nil {
		t.Fatal(err)
	}
	invite("replacement@example.test", "agent", "absent", 201)
	owner.request("POST", base+"/invitations/"+id("fill-1@example.test")+"/resend", map[string]string{}, 409)
	owner.request("DELETE", base+"/invitations/"+id("replacement@example.test"), nil, 204)
	owner.request("POST", base+"/invitations/"+id("fill-1@example.test")+"/resend", map[string]string{}, 204)

	// Promoting frees nothing extra; demoting needs a place and gets default hours.
	admin := &testClient{t: t, url: server.URL}
	admin.login("limit-admin@example.test")
	var user identity.User
	json.Unmarshal(admin.request("GET", "/api/v1/auth/session", nil, 200), &user)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'admin')`, wid, user.ID, user.Email); err != nil {
		t.Fatal(err)
	}
	member := base + "/members/" + user.ID
	owner.request("PATCH", member, map[string]any{"name": "Ada", "role": "agent"}, 409)
	owner.request("DELETE", base+"/invitations/"+id("fill-2@example.test"), nil, 204)
	owner.request("PATCH", member, map[string]any{"name": "Ada", "role": "agent"}, 204)
	admin.request("PATCH", member, map[string]any{"name": "Ada", "role": "agent", "work_hours": nil}, 403)
	hours := func() string {
		var v string
		pool.QueryRow(ctx, `SELECT coalesce(work_hours::text,'always') FROM workspace_members WHERE workspace_id=$1 AND user_id=$2`, wid, user.ID).Scan(&v)
		return v
	}
	if strings.Count(hours(), "540") != 6 {
		t.Fatal("demoted admin needs default hours", hours())
	}
	owner.request("PATCH", member, map[string]any{"name": "Ada", "role": "agent", "work_hours": []routingWindow{{1, 600, 660}}}, 204)
	owner.request("PATCH", member, map[string]any{"name": "Ada Two", "role": "agent"}, 204)
	if !strings.Contains(hours(), "600") {
		t.Fatal("an edit without hours keeps them", hours())
	}
	owner.request("PATCH", member, map[string]any{"name": "Ada", "role": "admin"}, 204)
	if hours() != "always" {
		t.Fatal("admins have no hours", hours())
	}
}

// postStatus reports the status instead of asserting it, so it is safe to call
// from another goroutine.
func postStatus(c *testClient, path string, body any) int {
	raw, _ := json.Marshal(body)
	r, _ := http.NewRequest("POST", c.url+path, bytes.NewReader(raw))
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Origin", "http://localhost:3000")
	r.Header.Set("X-CSRF", "1")
	r.AddCookie(c.cookie)
	res, err := http.DefaultClient.Do(r)
	if err != nil {
		return 0
	}
	res.Body.Close()
	return res.StatusCode
}
