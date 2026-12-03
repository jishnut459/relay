package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
)

func TestAutomationDraftIsolationAndRuntime(t *testing.T) {
	ctx := context.Background()
	pool := database(t)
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
	owner.login("automation-owner@example.test")
	workspace := owner.workspace("Automation test")
	other := owner.workspace("Other tenant")
	base := "/api/v1/workspaces/" + workspace
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	graph := automationGraph{Trigger: "keyword", Keyword: " Help ", Start: "menu", Nodes: []automationNode{
		{ID: "menu", Kind: "choice", Text: "Choose", Mode: "buttons", Choices: []automationChoice{{ID: "details", Label: "Details"}}},
		{ID: "send", Kind: "send", Text: "Original answer"}, {ID: "end", Kind: "end"},
	}, Edges: []automationEdge{{"menu", "details", "send"}, {"menu", "fallback", "end"}, {"send", "next", "end"}}}
	create := func(name string, g automationGraph) automationDraft {
		t.Helper()
		var draft automationDraft
		data := owner.request("POST", base+"/automations", automationDraft{Name: name, Graph: g}, 201)
		if err := json.Unmarshal(data, &draft); err != nil {
			t.Fatal(err)
		}
		return draft
	}
	incomplete := create("Incomplete", automationGraph{Trigger: "welcome"})
	draft := create("Support", graph)
	path := base + "/automations/" + draft.ID
	owner.request("GET", "/api/v1/workspaces/"+other+"/automations/"+draft.ID, nil, 404)
	owner.request("PUT", "/api/v1/workspaces/"+other+"/automations/"+draft.ID, draft, 404)
	stale := draft
	stale.Revision = 0
	owner.request("PUT", path, stale, 409)
	var invalid struct{ Errors []automationError }
	if err := json.Unmarshal(owner.request("POST", base+"/automations/"+incomplete.ID+"/publish", map[string]int{"revision": 1}, 200), &invalid); err != nil || len(invalid.Errors) == 0 {
		t.Fatalf("invalid publish response: %+v, %v", invalid, err)
	}
	owner.request("POST", path+"/publish", map[string]int{"revision": 1}, 409)
	owner.request("POST", path+"/simulate", map[string]any{"revision": 1, "text": "help", "opened": true}, 200)
	if count := routingValue[int](t, s, `SELECT count(*) FROM conversations WHERE workspace_id=$1`, workspace); count != 0 {
		t.Fatal("simulation created a chat")
	}

	// Seed versions to exercise live arbitration and stale replies without contacting Meta.
	activate := func(id string, g automationGraph) {
		t.Helper()
		version := routingValue[string](t, s, `INSERT INTO automation_versions(workspace_id,automation_id,graph,phone_id) VALUES($1,$2,$3,$4) RETURNING id`, workspace, id, g, "fake-"+workspace)
		execRouting(t, s, `UPDATE automations SET status='live',live_version=$2,live_trigger=$3,live_keyword=$4 WHERE id=$1`, id, version, g.Trigger, normalizeAutomationKeyword(g.Keyword))
	}
	activate(draft.ID, graph)
	welcome := automationGraph{Trigger: "welcome", Start: "send", Nodes: []automationNode{{ID: "send", Kind: "send", Text: "Welcome"}, {ID: "end", Kind: "end"}}, Edges: []automationEdge{{"send", "next", "end"}}}
	activate(create("Welcome", welcome).ID, welcome)
	afterHours := welcome
	afterHours.Trigger = "after_hours"
	afterHours.Nodes = append([]automationNode(nil), welcome.Nodes...)
	afterHours.Nodes[0].Text = "After hours"
	activate(create("After hours", afterHours).ID, afterHours)
	team := routingValue[string](t, s, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, workspace)
	owner.request("PUT", base+"/teams/"+team+"/routing", routingSettings{Mode: routingRotation, NoAgentReply: "Routing fallback", WorkingHours: []routingWindow{}}, 200)
	receive := func(id, kind, text, choice, prompt string) {
		t.Helper()
		msg := map[string]any{"id": id, "from": "919876543201", "type": kind, "timestamp": strconv.FormatInt(time.Now().Unix(), 10),
			"text": map[string]string{"body": text}}
		if kind == "interactive" {
			msg["context"] = map[string]string{"id": prompt}
			msg["interactive"] = map[string]any{"button_reply": map[string]string{"id": choice, "title": text}}
		}
		payload := envelop(map[string]any{"metadata": map[string]string{"phone_number_id": "fake-" + workspace}, "messages": []any{msg}})
		event := routingValue[string](t, s, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload)
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
	}
	receive("in-help", "text", " HELP ", "", "")
	receive("in-help", "text", " HELP ", "", "")
	if count := routingValue[int](t, s, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='outbound'`, workspace); count != 1 {
		t.Fatalf("expected one keyword prompt and no fallback, got %d outbound messages", count)
	}
	execRouting(t, s, `UPDATE messages SET provider_id='prompt-1',state='delivered' WHERE workspace_id=$1 AND automation_id=$2`, workspace, draft.ID)
	graph.Nodes[1].Text = "Updated answer"
	activate(draft.ID, graph)
	receive("in-stale", "interactive", "Details", "details", "older-prompt")
	if count := routingValue[int](t, s, `SELECT count(*) FROM automation_sessions WHERE workspace_id=$1`, workspace); count != 1 {
		t.Fatal("stale selection cleared the session")
	}
	receive("in-valid", "interactive", "Details", "details", "prompt-1")
	if body := routingValue[string](t, s, `SELECT body FROM messages WHERE workspace_id=$1 AND state='queued'`, workspace); body != "Original answer" {
		t.Fatalf("session did not use pinned version: %q", body)
	}
	chat := routingValue[string](t, s, `SELECT id FROM conversations WHERE workspace_id=$1`, workspace)
	receive("in-restart", "text", "help", "", "")
	owner.request("PATCH", base+"/conversations/"+chat, map[string]string{"status": "closed"}, 204)
	if count := routingValue[int](t, s, `SELECT count(*) FROM automation_sessions WHERE workspace_id=$1`, workspace); count != 0 {
		t.Fatal("agent closure left a session waiting")
	}
	if count := routingValue[int](t, s, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND direction='outbound' AND state='queued'`, workspace); count != 0 {
		t.Fatal("agent closure left a bot send queued")
	}

	graph.Nodes[0].Text = "[fail]"
	activate(draft.ID, graph)
	receive("in-failure", "text", "help", "", "")
	message := routingValue[string](t, s, `SELECT id FROM messages WHERE workspace_id=$1 AND state='queued'`, workspace)
	worker := &sendWorker{s: s}
	if err := worker.Work(ctx, &river.Job[SendArgs]{Args: SendArgs{Workspace: workspace, Message: message}}); err != nil {
		t.Fatal(err)
	}
	if status := routingValue[string](t, s, `SELECT outcome FROM automation_runs WHERE workspace_id=$1 AND automation_id=$2 ORDER BY id DESC LIMIT 1`, workspace, draft.ID); status != "failed" {
		t.Fatalf("failed send did not record outcome: %q", status)
	}
	if count := routingValue[int](t, s, `SELECT count(*) FROM automation_sessions WHERE workspace_id=$1`, workspace); count != 0 {
		t.Fatal("failed prompt left a session waiting")
	}
	receive("in-pause", "text", "help", "", "")
	owner.request("POST", path+"/pause", map[string]int{}, 200)
	if count := routingValue[int](t, s, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND state='queued'`, workspace); count != 0 {
		t.Fatal("pause left a bot message queued")
	}
	owner.request("PATCH", base+"/conversations/"+chat, map[string]string{"status": "closed"}, 204)
	receive("in-after-hours", "text", "other", "", "")
	if body := routingValue[string](t, s, `SELECT body FROM messages WHERE workspace_id=$1 AND state='queued'`, workspace); body != "After hours" {
		t.Fatalf("after-hours trigger did not take precedence over welcome: %q", body)
	}

	// Simulate onboarding evidence in PostgreSQL to verify the publish gate, without external sends.
	live := &Server{Pool: pool, Auth: auth, Origin: s.Origin}
	liveMux := http.NewServeMux()
	auth.Register(liveMux)
	live.Register(liveMux)
	liveServer := httptest.NewServer(identity.Protect(live.Origin, liveMux))
	defer liveServer.Close()
	owner.url = liveServer.URL
	owner.request("POST", path+"/publish", map[string]int{"revision": 1}, 409)
	ownerID := routingValue[string](t, s, `SELECT user_id FROM workspace_members WHERE workspace_id=$1 AND role='owner'`, workspace)
	execRouting(t, s, `UPDATE connections SET mode='live' WHERE workspace_id=$1`, workspace)
	execRouting(t, s, `UPDATE messages SET connection_mode='live' WHERE workspace_id=$1 AND provider_id='in-help'`, workspace)
	execRouting(t, s, `UPDATE messages SET connection_mode='live',report_sender_id=$2 WHERE workspace_id=$1 AND provider_id='prompt-1'`, workspace, ownerID)
	owner.request("POST", path+"/publish", map[string]int{"revision": 1}, 200)
	duplicate := create("Duplicate", graph)
	owner.request("POST", base+"/automations/"+duplicate.ID+"/publish", map[string]int{"revision": 1}, 409)
}
