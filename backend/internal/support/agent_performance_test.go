package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestAgentReportCalendarDays(t *testing.T) {
	location, err := time.LoadLocation("America/New_York")
	if err != nil {
		t.Fatal(err)
	}
	now := time.Date(2026, 3, 9, 1, 30, 0, 0, time.UTC)
	start, end, err := agentReportWindow(now, location, "", "")
	if err != nil || start.Format(reportDate) != "2026-03-02" || end.Format(reportDate) != "2026-03-09" || end.Sub(start) != 167*time.Hour {
		t.Fatalf("default period: %v to %v (%v)", start, end, err)
	}
	start, end, err = agentReportWindow(now, location, "2026-11-01", "2026-11-01")
	if err != nil || end.Sub(start) != 25*time.Hour {
		t.Fatalf("fall back day: %v to %v (%v)", start, end, err)
	}
	if _, _, err = agentReportWindow(now, location, "2026-02-30", "2026-03-01"); err == nil {
		t.Fatal("accepted an invalid calendar date")
	}
}

func TestAgentPerformanceSimulator(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local, auth.Origin = true, "http://localhost:3000"
	key, _ := Key("", true)
	s := &Server{Pool: pool, Auth: auth, Local: true, Origin: auth.Origin, Key: key}
	if err := s.Queue(ctx, true); err != nil {
		t.Fatal(err)
	}
	defer s.Jobs.Stop(ctx)
	mux := http.NewServeMux()
	auth.Register(mux)
	s.Register(mux)
	server := httptest.NewServer(identity.Protect(auth.Origin, mux))
	defer server.Close()
	owner := &testClient{t: t, url: server.URL}
	owner.login("report-owner@example.test")
	workspace := owner.workspace("Report test")
	base := "/api/v1/workspaces/" + workspace
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	owner.request("PATCH", base, map[string]string{"timezone": "Asia/Kolkata"}, 204)
	// Attribution is asserted against manual assignment only.
	defaultTeam := routingValue[string](t, s, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, workspace)
	owner.request("PUT", base+"/teams/"+defaultTeam+"/routing", routingSettings{Mode: routingDisabled}, 200)
	client := func(email, role string) (*testClient, string) {
		c := &testClient{t: t, url: server.URL}
		c.login(email)
		var u identity.User
		if err := json.Unmarshal(c.request("GET", "/api/v1/auth/session", nil, 200), &u); err != nil {
			t.Fatal(err)
		}
		if role != "" {
			if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,$4)`, workspace, u.ID, email, role); err != nil {
				t.Fatal(err)
			}
		}
		return c, u.ID
	}
	first, firstID := client("first@example.test", "agent")
	second, secondID := client("second@example.test", "agent")
	admin, adminID := client("admin@example.test", "admin")
	outsider, _ := client("other@example.test", "")
	other := outsider.workspace("Other workspace")
	otherBase := "/api/v1/workspaces/" + other
	reportPath := "/reports/agent-performance"
	first.request("GET", base+reportPath, nil, 403)
	outsider.request("GET", base+reportPath, nil, 403)
	owner.request("GET", base+reportPath+"?from=2026-03-01", nil, 400)
	owner.request("GET", base+reportPath+"?from=2026-03-02&through=2026-03-01", nil, 400)

	inbound := func(id string) {
		owner.request("POST", base+"/fake/inbound", map[string]string{
			"id": id, "phone": "919876543210", "name": "Customer", "body": "Hello",
		}, 202)
	}
	inbound("report-event-1")
	var conversation string
	eventually(t, func() bool {
		return pool.QueryRow(ctx, `SELECT id FROM conversations WHERE workspace_id=$1`, workspace).Scan(&conversation) == nil
	})
	path := base + "/conversations/" + conversation
	owner.request("PATCH", path, map[string]string{"assigned_to": firstID}, 204)
	owner.request("PATCH", path, map[string]string{"assigned_to": firstID}, 204)
	var team map[string]string
	if err := json.Unmarshal(owner.request("POST", base+"/teams", map[string]string{"name": "Escalations"}, 201), &team); err != nil {
		t.Fatal(err)
	}
	owner.request("PUT", base+"/teams/"+team["id"]+"/routing", routingSettings{Mode: routingDisabled}, 200)
	owner.request("PATCH", path, map[string]string{"team_id": team["id"], "assigned_to": secondID}, 204)
	second.request("POST", path+"/messages", map[string]any{"body": "Private", "note": true, "client_key": "report-private"}, 201)
	second.request("POST", path+"/messages", map[string]string{"body": "[fail] rejected", "client_key": "report-failed"}, 201)
	payload := map[string]string{"body": "[retry] accepted", "client_key": "report-reply"}
	second.request("POST", path+"/messages", payload, 201)
	second.request("POST", path+"/messages", payload, 200)
	eventually(t, func() bool {
		var count int
		return pool.QueryRow(ctx, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND ((client_key='report-reply' AND state='read') OR (client_key='report-failed' AND state='failed'))`, workspace).Scan(&count) == nil && count == 2
	})
	admin.request("PATCH", path, map[string]string{"status": "closed"}, 204)
	admin.request("PATCH", path, map[string]string{"status": "closed"}, 204)
	inbound("report-event-2")
	inbound("report-event-2")
	eventually(t, func() bool {
		var status string
		return pool.QueryRow(ctx, `SELECT status FROM conversations WHERE id=$1`, conversation).Scan(&status) == nil && status == "open"
	})

	type score struct {
		ID            string   `json:"agent_id"`
		Assigned      int      `json:"assigned"`
		Unanswered    int      `json:"unanswered"`
		Replied       int      `json:"replied"`
		Resolved      int      `json:"resolved"`
		WithoutReply  int      `json:"without_reply"`
		ReplySamples  int      `json:"first_reply_samples"`
		FirstReply    *float64 `json:"first_reply_seconds"`
		Resolve       *float64 `json:"resolve_seconds"`
		ActiveSeconds float64  `json:"active_seconds"`
		Former        bool     `json:"former"`
	}
	read := func(c *testClient, baseURL, query string) (map[string]score, map[string]int) {
		t.Helper()
		var result struct {
			Agents    []score
			Open      map[string]int `json:"open_now"`
			Simulator bool
		}
		body := c.request("GET", baseURL+reportPath+query, nil, 200)
		if err := json.Unmarshal(body, &result); err != nil || !result.Simulator {
			t.Fatalf("report response: %s (%v)", body, err)
		}
		scores := make(map[string]score, len(result.Agents))
		for _, row := range result.Agents {
			scores[row.ID] = row
		}
		return scores, result.Open
	}
	scores, open := read(admin, base, "")
	if one, two, closer := scores[firstID], scores[secondID], scores[adminID]; one.Assigned != 1 || one.Unanswered != 1 || one.FirstReply != nil ||
		two.Assigned != 2 || two.Replied != 1 || two.Unanswered != 0 || two.ReplySamples != 1 || two.FirstReply == nil ||
		closer.Resolved != 1 || closer.WithoutReply != 0 || closer.Resolve == nil || open[secondID] != 1 {
		t.Fatalf("wrong attribution: %+v, live %+v", scores, open)
	}
	summary := func(query string) teamSummary {
		t.Helper()
		var result struct {
			Team teamSummary `json:"team"`
		}
		if err := json.Unmarshal(owner.request("GET", base+reportPath+query, nil, 200), &result); err != nil {
			t.Fatal(err)
		}
		return result.Team
	}
	// The reopened chat ends on a customer message, so it is waiting now.
	if got := summary(""); got.Waiting != 1 || got.LongestWait == nil || got.Resolved != 1 ||
		got.FirstReply == nil || got.PreviousResolved != nil || got.PreviousFirstReply != nil {
		t.Fatalf("wrong team summary: %+v", got)
	}
	// Both periods are after reporting began, so the earlier one is comparable.
	if _, err := pool.Exec(ctx, `UPDATE agent_reporting_start SET started_at='2020-01-01'`); err != nil {
		t.Fatal(err)
	}
	if got := summary(""); got.PreviousResolved == nil || *got.PreviousResolved != 0 || got.PreviousFirstReply != nil {
		t.Fatalf("wrong previous period: %+v", got)
	}
	otherScores, _ := read(outsider, otherBase, "")
	if len(otherScores) != 1 || otherScores[secondID].Assigned != 0 {
		t.Fatalf("cross-workspace rows: %+v", otherScores)
	}
	outsider.request("GET", otherBase+reportPath+"?team="+team["id"], nil, 404)
	second.request("POST", otherBase+"/conversations/"+conversation+"/activity", map[string]any{}, 403)
	outsider.request("POST", otherBase+"/conversations/"+conversation+"/activity", map[string]any{
		"stream": "00000000-0000-0000-0000-000000000001", "number": 1,
	}, 404)

	activity := func(stream string, number int, pause bool) {
		second.request("POST", path+"/activity", map[string]any{"stream": stream, "number": number, "pause": pause}, 204)
	}
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, query, args...); err != nil {
			t.Fatal(err)
		}
	}
	stream := "00000000-0000-0000-0000-000000000001"
	peer := "00000000-0000-0000-0000-000000000002"
	activity(stream, 1, false)
	exec(`UPDATE agent_activity_sessions SET sampled_at=clock_timestamp()-interval '15 seconds' WHERE workspace_id=$1`, workspace)
	var concurrent sync.WaitGroup
	concurrent.Add(2)
	go func() { defer concurrent.Done(); activity(stream, 2, false) }()
	go func() { defer concurrent.Done(); activity(peer, 1, false) }()
	concurrent.Wait()
	activity(stream, 2, false)
	exec(`UPDATE agent_activity_sessions SET sampled_at=clock_timestamp()-interval '45 seconds' WHERE workspace_id=$1`, workspace)
	activity(stream, 3, false)
	activity(stream, 4, true)
	activity(stream, 5, false)
	second.request("POST", path+"/activity", map[string]any{"stream": "bad", "number": 1}, 400)
	second.request("PATCH", path, map[string]string{"status": "closed"}, 204)
	owner.request("DELETE", base+"/members/"+secondID, nil, 204)
	scores, open = read(owner, base, "?team="+team["id"])
	if two := scores[secondID]; !two.Former || two.Assigned != 2 || two.Resolved != 1 || two.WithoutReply != 1 ||
		two.ActiveSeconds < 14.9 || two.ActiveSeconds > 15.01 || open[secondID] != 0 || scores[firstID].Assigned != 0 {
		t.Fatalf("wrong team, historical or activity report: %+v, live %+v", scores, open)
	}
	exec(`INSERT INTO agent_activity_intervals(workspace_id,agent_id,conversation_id,team_id,started_at,ended_at)
	      VALUES($1,$2,$3,$4,'2025-01-01 18:29:55+00','2025-01-01 18:30:10+00')`, workspace, secondID, conversation, team["id"])
	scores, _ = read(owner, base, "?from=2025-01-02&through=2025-01-02")
	if two := scores[secondID]; two.ActiveSeconds != 10 || two.Assigned != 0 {
		t.Fatalf("activity was not clipped to workspace midnight: %+v", two)
	}
}
