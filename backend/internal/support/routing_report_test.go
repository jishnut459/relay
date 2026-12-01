package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
)

func TestAutomaticRoutingAgentPerformance(t *testing.T) {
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
	server := httptest.NewServer(identity.Protect(s.Origin, mux))
	defer server.Close()

	owner := &testClient{t: t, url: server.URL}
	owner.login("routing-report-owner@example.test")
	workspace := owner.workspace("Routing report")
	base := "/api/v1/workspaces/" + workspace
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	defaultTeam := routingValue[string](t, s, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, workspace)
	agents := make(map[string]*testClient)
	for _, email := range []string{"routing-report-a@example.test", "routing-report-b@example.test"} {
		client := &testClient{t: t, url: server.URL}
		client.login(email)
		var user identity.User
		if err := json.Unmarshal(client.request("GET", "/api/v1/auth/session", nil, 200), &user); err != nil {
			t.Fatal(err)
		}
		execRouting(t, s, `INSERT INTO workspace_members(workspace_id,user_id,email,role,available)
			VALUES($1,$2,$3,'agent',true)`, workspace, user.ID, email)
		agents[user.ID] = client
	}
	policy := defaultRouting()
	policy.Mode, policy.TimeoutSeconds, policy.RetainAssignee = routingRotation, 60, true
	policy.NoAgentReply = "Someone will be with you shortly."
	owner.request("PUT", base+"/teams/"+defaultTeam+"/routing", policy, 200)

	receive := func(phone, message string) string {
		t.Helper()
		payload := routingEnvelope("fake-"+workspace, phone, message, time.Now())
		event := routingValue[string](t, s, `INSERT INTO webhook_events(digest,payload)
			VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload)
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
		return routingValue[string](t, s, `SELECT c.id FROM conversations c
			JOIN contacts p ON (c.workspace_id,c.contact_id)=(p.workspace_id,p.id)
			WHERE c.workspace_id=$1 AND p.phone=$2`, workspace, phone)
	}
	assignee := func(conversation string) string {
		t.Helper()
		return routingValue[string](t, s, `SELECT coalesce(assigned_to::text,'') FROM conversations
			WHERE workspace_id=$1 AND id=$2`, workspace, conversation)
	}

	chat := receive("911701", "report-inbound")
	first := assignee(chat)
	receive("911701", "report-inbound") // Replay the provider ID in another webhook.
	timeout := routingTimeoutArgs{Workspace: workspace, Conversation: chat, Turn: 1}
	timeout.Cycle = routingValue[string](t, s, `SELECT cycle_id FROM conversation_routing WHERE conversation_id=$1`, chat)
	worker := &routingTimeoutWorker{s: s}
	for range 2 {
		if err := worker.Work(ctx, &river.Job[routingTimeoutArgs]{Args: timeout}); err != nil {
			t.Fatal(err)
		}
	}
	second := assignee(chat)
	if agents[first] == nil || agents[second] == nil || first == second {
		t.Fatalf("expected a single timeout handoff between the two agents: %q to %q", first, second)
	}

	path := base + "/conversations/" + chat
	agents[second].request("POST", path+"/messages",
		map[string]string{"body": "I can help.", "client_key": "routing-report-human"}, 201)
	eventually(t, func() bool {
		return routingValue[bool](t, s, `SELECT EXISTS(SELECT 1 FROM messages
			WHERE conversation_id=$1 AND client_key='routing-report-human' AND state='read')`, chat)
	})
	agents[second].request("PATCH", path, map[string]string{"status": "closed"}, 204)
	receive("911701", "report-retained-reopen")
	receive("911701", "report-retained-reopen")
	if got := assignee(chat); got != second {
		t.Fatalf("reopened conversation assigned to %q, want %q", got, second)
	}

	var specialist map[string]string
	if err := json.Unmarshal(owner.request("POST", base+"/teams", map[string]string{"name": "Specialists"}, 201), &specialist); err != nil {
		t.Fatal(err)
	}
	specialTeam := specialist["id"]
	execRouting(t, s, `INSERT INTO team_members(workspace_id,team_id,user_id) VALUES($1,$2,$3)`, workspace, specialTeam, first)
	agents[second].request("PATCH", path, map[string]string{"status": "closed"}, 204)
	owner.request("PATCH", path, map[string]string{"team_id": specialTeam}, 204)
	specialPolicy := policy
	specialPolicy.Mode, specialPolicy.TimeoutSeconds = routingLeast, 0
	owner.request("PUT", base+"/teams/"+specialTeam+"/routing", specialPolicy, 200)
	receive("911701", "report-specialist-reopen")
	if got := assignee(chat); got != first {
		t.Fatalf("specialist reopen assigned to %q, want %q", got, first)
	}

	for _, agent := range agents {
		agent.request("PATCH", base+"/availability", map[string]bool{"available": false}, 204)
	}
	queued := receive("911702", "report-fallback")
	receive("911702", "report-fallback")
	eventually(t, func() bool {
		return routingValue[bool](t, s, `SELECT EXISTS(SELECT 1 FROM messages
			WHERE conversation_id=$1 AND direction='outbound' AND state='read')`, queued)
	})
	if assignee(queued) != "" {
		t.Fatal("fallback conversation should remain in the team queue")
	}

	// Keep assignment ends and event-time team attribution visible independently
	// of the report aggregates or the conversation's current state.
	facts := routingValue[string](t, s, `SELECT string_agg(kind||':'||agent_id||':'||team_id,',' ORDER BY id)
		FROM agent_report_events WHERE workspace_id=$1 AND conversation_id=$2 AND kind IN ('assigned','unassigned')`, workspace, chat)
	wantFacts := "assigned:" + first + ":" + defaultTeam + ",unassigned:" + first + ":" + defaultTeam +
		",assigned:" + second + ":" + defaultTeam + ",unassigned:" + second + ":" + defaultTeam +
		",assigned:" + second + ":" + defaultTeam + ",unassigned:" + second + ":" + defaultTeam +
		",assigned:" + first + ":" + specialTeam
	if facts != wantFacts {
		t.Fatalf("assignment events: got %s, want %s", facts, wantFacts)
	}
	if got := routingValue[int](t, s, `SELECT count(*) FROM agent_report_events WHERE workspace_id=$1 AND conversation_id=$2
		AND kind IN ('assigned','unassigned','reply')`, workspace, queued); got != 0 {
		t.Fatalf("fallback produced %d human report events", got)
	}

	type score struct {
		ID           string   `json:"agent_id"`
		Assigned     int      `json:"assigned"`
		Unanswered   int      `json:"unanswered"`
		Replied      int      `json:"replied"`
		Resolved     int      `json:"resolved"`
		WithoutReply int      `json:"without_reply"`
		ReplySamples int      `json:"first_reply_samples"`
		FirstReply   *float64 `json:"first_reply_seconds"`
		Resolve      *float64 `json:"resolve_seconds"`
	}
	for _, check := range []struct {
		team, agent                string
		assigned, unanswered, open int
	}{
		{defaultTeam, first, 1, 1, 0},
		{defaultTeam, second, 2, 1, 0},
		{specialTeam, first, 1, 1, 1},
	} {
		var report struct {
			Agents    []score        `json:"agents"`
			Open      map[string]int `json:"open_now"`
			Simulator bool           `json:"simulator"`
		}
		body := owner.request("GET", base+"/reports/agent-performance?team="+check.team, nil, http.StatusOK)
		if err := json.Unmarshal(body, &report); err != nil || !report.Simulator {
			t.Fatalf("simulator report: %s (%v)", body, err)
		}
		scores := make(map[string]score, len(report.Agents))
		for _, row := range report.Agents {
			scores[row.ID] = row
		}
		row := scores[check.agent]
		if row.Assigned != check.assigned || row.Unanswered != check.unanswered || report.Open[check.agent] != check.open {
			t.Fatalf("team %s: row %+v, live %+v", check.team, row, report.Open)
		}
		if check.agent == second {
			if row.Replied != 1 || row.ReplySamples != 1 || row.Resolved != 2 || row.WithoutReply != 1 ||
				row.FirstReply == nil || *row.FirstReply <= 0 || row.Resolve == nil || *row.Resolve <= 0 {
				t.Fatalf("wrong handoff reply or resolution credit: %+v", row)
			}
		} else if row.Replied != 0 || row.ReplySamples != 0 || row.Resolved != 0 || row.WithoutReply != 0 ||
			row.FirstReply != nil || row.Resolve != nil {
			t.Fatalf("agent without a human reply or close received credit: %+v", row)
		}
	}
}
