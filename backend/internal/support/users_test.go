package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestUserAccessValidation(t *testing.T) {
	for _, tc := range []struct {
		input accessInput
		valid bool
	}{
		{accessInput{Name: "Agent", Email: " AGENT@EXAMPLE.TEST ", Role: "agent"}, true},
		{accessInput{Email: "agent@example.test", Role: "admin"}, true},
		{accessInput{Email: "bad", Role: "agent"}, false},
		{accessInput{Email: "agent@example.test", Role: "owner"}, false},
		{accessInput{Email: "agent@example.test", Role: "agent", Name: strings.Repeat("n", 121)}, false},
		{accessInput{Email: "agent@example.test", Role: "agent", Name: "A\nB"}, false},
		{accessInput{Email: "agent@example.test", Role: "agent", TeamIDs: []string{"bad"}}, false},
		{accessInput{Email: "agent@example.test", Role: "agent", TeamIDs: []string{"00000000-0000-0000-0000-000000000001", "00000000-0000-0000-0000-000000000001"}}, false},
	} {
		in := tc.input
		if got := in.validate() == ""; got != tc.valid {
			t.Fatalf("%+v: valid=%v", tc.input, got)
		}
	}
}

func TestUserManagementInvitationLifecycleAndIsolation(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	smtp, mails := smtpCapture(t)
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = true
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: "http://localhost:3000", SMTP: smtp}
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("users-owner@example.test")
	wid := owner.workspace("Acme")
	other := owner.workspace("Other")
	base := "/api/v1/workspaces/" + wid
	foreign := "/api/v1/workspaces/" + other
	var ownerUser map[string]string
	json.Unmarshal(owner.request("GET", "/api/v1/auth/session", nil, 200), &ownerUser)
	var teams []struct {
		ID, Name string
		Default  bool `json:"is_default"`
	}
	json.Unmarshal(owner.request("GET", base+"/teams", nil, 200), &teams)
	if len(teams) != 1 || !teams[0].Default {
		t.Fatalf("default team: %+v", teams)
	}
	var saved map[string]string
	json.Unmarshal(owner.request("POST", base+"/teams", map[string]string{"name": "Support"}, 201), &saved)
	team := saved["id"]
	owner.request("POST", base+"/teams", map[string]string{"name": " support "}, 409)
	owner.request("POST", base+"/teams", map[string]string{"name": " "}, 400)
	owner.request("PATCH", foreign+"/teams/"+team, map[string]string{"name": "Stolen"}, 404)
	owner.request("PATCH", base+"/teams/"+team, map[string]string{"name": "Customer Support"}, 200)
	tokenFromMail := func() string {
		t.Helper()
		select {
		case mail := <-mails:
			m := regexp.MustCompile(`invite=([A-Za-z0-9_-]+)`).FindStringSubmatch(capturedPlainText(t, mail))
			if len(m) != 2 {
				t.Fatalf("missing invitation link: %s", mail)
			}
			return m[1]
		case <-time.After(5 * time.Second):
			t.Fatal("no invitation email")
		}
		return ""
	}
	input := map[string]any{"name": "Maya Support", "email": "users-agent@example.test", "role": "agent", "team_ids": []string{team}}
	json.Unmarshal(owner.request("POST", base+"/invitations", input, 201), &saved)
	inviteID := saved["id"]
	firstToken := tokenFromMail()
	anonymous := &testClient{t: t, url: server.URL}
	preview := anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": firstToken}, 200)
	if !strings.Contains(string(preview), "Maya Support") || !strings.Contains(string(preview), "Acme") {
		t.Fatalf("preview: %s", preview)
	}
	anonymous.request("GET", base+"/invitations", nil, 401)
	owner.request("POST", base+"/invitations", input, 409)
	owner.request("POST", foreign+"/invitations/"+inviteID+"/resend", map[string]string{}, 404)
	owner.request("DELETE", foreign+"/invitations/"+inviteID, nil, 404)
	owner.request("POST", foreign+"/invitations", input, 400) // Cannot import a team from another workspace.
	s.SMTP = "127.0.0.1:1"
	owner.request("POST", base+"/invitations/"+inviteID+"/resend", map[string]string{}, 503)
	anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": firstToken}, 200) // SMTP failure preserves old link.
	owner.request("POST", base+"/invitations", map[string]string{"email": "failed@example.test", "role": "agent"}, 503)
	var count int
	pool.QueryRow(ctx, `SELECT count(*) FROM invitations WHERE email='failed@example.test'`).Scan(&count)
	if count != 0 {
		t.Fatal("failed email left a pending invitation")
	}
	s.SMTP = smtp
	owner.request("POST", base+"/invitations/"+inviteID+"/resend", map[string]string{}, 204)
	token := tokenFromMail()
	anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": firstToken}, 400)
	owner.request("POST", "/api/v1/invitations/accept", map[string]string{"token": token}, 400) // Wrong signed-in email cannot consume the link.
	agent := &testClient{t: t, url: server.URL}
	agent.login("users-agent@example.test")
	var user map[string]string
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	agent.request("POST", "/api/v1/invitations/accept", map[string]string{"token": token}, 200)
	agent.request("POST", "/api/v1/invitations/accept", map[string]string{"token": token}, 400)
	anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": token}, 400)
	var member struct {
		Name, Role string
		WorkHours  []routingWindow `json:"work_hours"`
		Teams      []string        `json:"team_ids"`
	}
	var roster []json.RawMessage
	json.Unmarshal(owner.request("GET", base+"/members", nil, 200), &roster)
	for _, raw := range roster {
		if strings.Contains(string(raw), user["id"]) {
			json.Unmarshal(raw, &member)
		}
	}
	if member.Name != "Maya Support" || member.Role != "agent" || len(member.WorkHours) != 6 || len(member.Teams) != 1 || member.Teams[0] != team {
		t.Fatalf("accepted access differs: %+v", member)
	}
	agent.request("GET", base+"/invitations", nil, 403)
	agent.request("POST", base+"/invitations", input, 403)
	agent.request("PATCH", base+"/members/"+ownerUser["id"], input, 403)
	owner.request("PATCH", base+"/members/"+ownerUser["id"], input, 403)
	owner.request("DELETE", base+"/members/"+ownerUser["id"], nil, 403)
	owner.request("PATCH", foreign+"/members/"+user["id"], input, 404)
	owner.request("POST", base+"/invitations", input, 409) // Existing member cannot be invited again.
	// Expiration, revocation and resend of an expired invitation are independent of membership.
	input["email"] = "next-agent@example.test"
	json.Unmarshal(owner.request("POST", base+"/invitations", input, 201), &saved)
	nextID := saved["id"]
	expired := tokenFromMail()
	if _, err := pool.Exec(ctx, `UPDATE invitations SET expires_at=now()-interval '1 second' WHERE id=$1`, nextID); err != nil {
		t.Fatal(err)
	}
	anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": expired}, 400)
	if list := owner.request("GET", base+"/invitations", nil, 200); !strings.Contains(string(list), "expired") {
		t.Fatalf("expired status missing: %s", list)
	}
	owner.request("POST", base+"/invitations/"+nextID+"/resend", map[string]string{}, 204)
	revoked := tokenFromMail()
	owner.request("DELETE", base+"/invitations/"+nextID, nil, 204)
	anonymous.request("POST", "/api/v1/invitations/preview", map[string]string{"token": revoked}, 400)
	owner.request("DELETE", base+"/invitations/"+nextID, nil, 404)
	// Promotion expands access; demotion takes effect on the next request.
	input["email"] = "users-agent@example.test"
	input["role"] = "admin"
	owner.request("PATCH", base+"/members/"+user["id"], input, 204)
	agent.request("GET", base+"/invitations", nil, 200)
	input["role"] = "agent"
	owner.request("PATCH", base+"/members/"+user["id"], input, 204)
	agent.request("GET", base+"/invitations", nil, 403)
	owner.request("DELETE", base+"/members/"+user["id"], nil, 204)
	agent.request("GET", base+"/members", nil, 403)
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM audit WHERE workspace_id=$1 AND (action LIKE 'invitation %' OR action LIKE 'member %')`, wid).Scan(&count); err != nil || count < 8 {
		t.Fatalf("audit records: %d, %v", count, err)
	}
}

func TestTeamConversationAndAttachmentAccess(t *testing.T) {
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
	owner.login("team-owner@example.test")
	wid := owner.workspace("Teams")
	base := "/api/v1/workspaces/" + wid
	agent := &testClient{t: t, url: server.URL}
	agent.login("team-agent@example.test")
	var user map[string]string
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'agent')`, wid, user["id"], user["email"]); err != nil {
		t.Fatal(err)
	}
	var saved map[string]string
	json.Unmarshal(owner.request("POST", base+"/teams", map[string]string{"name": "Sales"}, 201), &saved)
	team := saved["id"]
	createConversation := func(phone string) string {
		t.Helper()
		var id string
		if err := pool.QueryRow(ctx, `WITH p AS (INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$2) RETURNING id) INSERT INTO conversations(workspace_id,contact_id,last_inbound) SELECT $1,id,now() FROM p RETURNING id`, wid, phone).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	sales := createConversation("111")
	unassigned := createConversation("222")
	other := createConversation("333")
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"team_id": team}, 204)
	input := map[string]any{"name": "Sales agent", "role": "agent", "team_ids": []string{team}}
	owner.request("PATCH", base+"/members/"+user["id"], input, 204)
	// Being in the team is not enough: nothing is assigned to this agent yet.
	if list := string(agent.request("GET", base+"/conversations", nil, 200)); strings.Contains(list, sales) {
		t.Fatalf("unassigned team chat leaked: %s", list)
	}
	agent.request("GET", base+"/conversations/"+sales, nil, 404)
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"assigned_to": user["id"]}, 204)
	list := string(agent.request("GET", base+"/conversations?limit=1", nil, 200))
	if !strings.Contains(list, sales) || strings.Contains(list, unassigned) {
		t.Fatalf("team list leaked: %s", list)
	}
	agent.request("GET", base+"/conversations?before="+other, nil, 200) // Invisible cursor cannot disclose hidden history.
	for _, suffix := range []string{"", "/messages", "/audit"} {
		agent.request("GET", base+"/conversations/"+other+suffix, nil, 404)
	}
	agent.request("PATCH", base+"/conversations/"+other, map[string]string{"status": "closed"}, 404)
	agent.request("POST", base+"/conversations/"+other+"/messages", map[string]any{"body": "hidden note", "note": true, "client_key": "hidden-note"}, 404)
	agent.request("GET", base+"/conversations/"+sales+"/messages", nil, 200)
	agent.request("PATCH", base+"/conversations/"+unassigned, map[string]string{"assigned_to": user["id"]}, 404)
	owner.request("PATCH", base+"/conversations/"+unassigned, map[string]string{"assigned_to": user["id"]}, 400) // Agent cannot receive inaccessible team work.
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"assigned_to": user["id"]}, 204)
	agent.request("GET", base+"/conversations/"+sales, nil, 200)
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"assigned_to": ""}, 204)
	agent.request("GET", base+"/conversations/"+sales, nil, 404)
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"assigned_to": user["id"]}, 204)
	var media string
	if err := pool.QueryRow(ctx, `INSERT INTO media(workspace_id,content_type,data) VALUES($1,'application/pdf','pdf') RETURNING id`, wid).Scan(&media); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,media_id) VALUES($1,$2,'inbound',$3)`, wid, other, media); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", base+"/media/"+media, nil, 404)
	agent.request("POST", base+"/conversations/"+sales+"/messages", map[string]any{"body": "stolen attachment", "media_id": media, "note": true, "client_key": "attachment-leak"}, 400)
	owner.request("GET", base+"/media/"+media, nil, 200)
	if _, err := pool.Exec(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,media_id) VALUES($1,$2,'inbound',$3)`, wid, sales, media); err != nil {
		t.Fatal(err)
	}
	agent.request("GET", base+"/media/"+media, nil, 200)
	// An agent may transfer their chat to another team and then loses access.
	var defaults []struct {
		ID      string
		Default bool `json:"is_default"`
	}
	json.Unmarshal(owner.request("GET", base+"/teams", nil, 200), &defaults)
	defaultID := ""
	for _, team := range defaults {
		if team.Default {
			defaultID = team.ID
		}
	}
	agent.request("PATCH", base+"/conversations/"+sales, map[string]string{"team_id": defaultID}, 204)
	agent.request("GET", base+"/conversations/"+sales, nil, 404)
	owner.request("GET", base+"/conversations/"+sales, nil, 200)
	// Default-team membership widens who can be given chats, not what agents see.
	input["team_ids"] = []string{defaultID}
	owner.request("PATCH", base+"/members/"+user["id"], input, 204)
	agent.request("GET", base+"/conversations/"+other, nil, 404)
	owner.request("PATCH", base+"/conversations/"+sales, map[string]string{"assigned_to": user["id"]}, 204)
	owner.request("DELETE", base+"/members/"+user["id"], nil, 204)
	var assigned *string
	pool.QueryRow(ctx, `SELECT assigned_to::text FROM conversations WHERE id=$1`, sales).Scan(&assigned)
	if assigned != nil {
		t.Fatal("removed member retained assigned work")
	}
	agent.request("GET", base+"/media/"+media, nil, 403)
}
