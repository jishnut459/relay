package support

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"sort"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
)

func TestRoutingWorkingHours(t *testing.T) {
	policy := defaultRouting()
	start := time.Date(2026, 11, 30, 3, 30, 0, 0, time.UTC) // Monday, 09:00 in Kolkata.
	if !policy.withinHours(start, "") {
		t.Fatal("default schedule should always be open")
	}
	policy.WorkingHours = []routingWindow{{Day: 1, Start: 540, End: 1020}}
	for _, tc := range []struct {
		offset time.Duration
		open   bool
	}{
		{-time.Second, false}, {0, true}, {8*time.Hour - time.Second, true},
		{8 * time.Hour, false}, {24 * time.Hour, false},
	} {
		if got := policy.withinHours(start.Add(tc.offset), "Asia/Kolkata"); got != tc.open {
			t.Errorf("offset %v: open=%v, want %v", tc.offset, got, tc.open)
		}
	}
	if policy.withinHours(start, "invalid-zone") || !policy.withinHours(start.Add(330*time.Minute), "invalid-zone") {
		t.Fatal("invalid timezone should fall back to UTC")
	}
	policy.WorkingHours = []routingWindow{}
	if policy.withinHours(start, "UTC") {
		t.Fatal("an empty restricted schedule should always be closed")
	}
}

func TestInboundRouting(t *testing.T) {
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
	owner.login("routing-owner@example.test")
	wid := owner.workspace("Routing")
	base := "/api/v1/workspaces/" + wid
	other := owner.workspace("Other tenant")
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	team := routingValue[string](t, s, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, wid)
	phoneID := "fake-" + wid
	path := base + "/teams/" + team + "/routing"
	owner.request("GET", "/api/v1/workspaces/"+other+"/teams/"+team+"/routing", nil, 404)
	owner.request("PUT", "/api/v1/workspaces/"+other+"/teams/"+team+"/routing", defaultRouting(), 404)

	member := func(email, role string, available bool) (*testClient, string) {
		t.Helper()
		client := &testClient{t: t, url: server.URL}
		client.login(email)
		var u identity.User
		if err := json.Unmarshal(client.request("GET", "/api/v1/auth/session", nil, 200), &u); err != nil {
			t.Fatal(err)
		}
		execRouting(t, s, `INSERT INTO workspace_members(workspace_id,user_id,email,role,available)
			VALUES($1,$2,$3,$4,$5)`, wid, u.ID, email, role, available)
		return client, u.ID
	}
	agent, agentID := member("routing-agent@example.test", "agent", true)
	second, secondID := member("routing-next@example.test", "agent", true)
	admin, adminID := member("routing-admin@example.test", "admin", true)
	agent.request("GET", path, nil, 403)
	agent.request("PUT", path, defaultRouting(), 403)
	var defaults routingSettings
	if err := json.Unmarshal(admin.request("GET", path, nil, 200), &defaults); err != nil {
		t.Fatal(err)
	}
	if defaults.Mode != routingDisabled || !defaults.SkipAway || defaults.WorkingHours != nil {
		t.Fatalf("unexpected defaults: %+v", defaults)
	}
	invalid := defaults
	invalid.WorkingHours = []routingWindow{{1, 540, 600}, {1, 599, 610}}
	owner.request("PUT", path, invalid, 400)
	invalid = defaults
	invalid.TimeoutSeconds = 1
	owner.request("PUT", path, invalid, 400)

	order := []string{agentID, secondID}
	sort.Strings(order)
	accept := func(phone, key string, when time.Time) string {
		t.Helper()
		var event string
		payload := routingEnvelope(phoneID, phone, key, when)
		err := pool.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload).Scan(&event)
		if err != nil {
			t.Fatal(err)
		}
		return event
	}
	receive := func(phone, key string) string {
		t.Helper()
		if err := s.processEvent(ctx, accept(phone, key, time.Now())); err != nil {
			t.Fatal(err)
		}
		return routingValue[string](t, s, `SELECT c.id FROM conversations c JOIN contacts p ON (c.workspace_id,c.contact_id)=(p.workspace_id,p.id)
			WHERE c.workspace_id=$1 AND p.phone=$2`, wid, phone)
	}
	conversation := func(id string) string { return base + "/conversations/" + id }
	assigned := func(id, want string) {
		t.Helper()
		got := routingValue[string](t, s, `SELECT coalesce(assigned_to::text,'') FROM conversations WHERE workspace_id=$1 AND id=$2`, wid, id)
		if got != want {
			t.Fatalf("conversation %s assignee %q, want %q", id, got, want)
		}
	}
	fallbacks := func(id string, want int) {
		t.Helper()
		got := routingValue[int](t, s, `SELECT count(*) FROM messages WHERE workspace_id=$1 AND conversation_id=$2
			AND client_key LIKE 'routing:%' AND report_sender_id IS NULL`, wid, id)
		if got != want {
			t.Fatalf("conversation %s has %d unattributed fallback replies, want %d", id, got, want)
		}
	}

	legacy := receive("9101", "legacy")
	assigned(legacy, "")
	if routingValue[bool](t, s, `SELECT team_id IS NULL FROM conversations WHERE id=$1`, legacy) != true {
		t.Fatal("disabled routing changed the implicit default team")
	}
	owner.request("PATCH", conversation(legacy), map[string]bool{"auto": true}, 204)

	policy := defaults
	policy.Mode, policy.NoAgentReply = routingRotation, "We will reply shortly."
	admin.request("PUT", path, policy, 200)
	first := receive("9102", "first")
	assigned(first, order[0])
	receive("9102", "first") // Retried provider event in a different envelope.
	receive("9102", "first-follow-up")
	assigned(first, order[0])
	if got := routingValue[int](t, s, `SELECT count(*) FROM messages WHERE conversation_id=$1`, first); got != 2 {
		t.Fatalf("duplicate inbound inserted another message: %d", got)
	}
	secondChat := receive("9103", "second")
	assigned(secondChat, order[1])
	assigned(receive("9104", "third"), order[0])

	policy.RetainAssignee = true
	owner.request("PUT", path, policy, 200)
	owner.request("PATCH", conversation(first), map[string]string{"status": "closed"}, 204)
	receive("9102", "retained-reopen")
	assigned(first, order[0])
	owner.request("PATCH", conversation(first), map[string]string{"status": "closed"}, 204)
	execRouting(t, s, `UPDATE workspace_members SET available=false WHERE workspace_id=$1 AND user_id=$2`, wid, order[0])
	receive("9102", "rerouted-reopen")
	assigned(first, order[1])
	if got := routingValue[int](t, s, `SELECT count(*) FROM agent_report_events WHERE conversation_id=$1 AND kind='assigned'`, first); got != 3 {
		t.Fatalf("expected one assignment start per cycle, got %d", got)
	}

	for _, client := range []*testClient{agent, second} {
		client.request("PATCH", base+"/availability", map[string]bool{"available": false}, 204)
	}
	away := receive("9105", "away")
	assigned(away, "")
	receive("9105", "away")
	receive("9105", "away-follow-up")
	fallbacks(away, 1)
	owner.request("PATCH", conversation(away), map[string]string{"status": "closed"}, 204)
	receive("9105", "away-reopen")
	fallbacks(away, 2)
	policy.SkipAway = false
	owner.request("PUT", path, policy, 200)
	assigned(receive("9106", "away-ok"), order[0])

	policy.IncludeAdmins, policy.SkipAway = true, true
	owner.request("PATCH", base+"/availability", map[string]bool{"available": false}, 204)
	owner.request("PUT", path, policy, 200)
	assigned(receive("9107", "admin-eligible"), adminID)
	policy.WorkingHours = []routingWindow{}
	owner.request("PUT", path, policy, 200)
	afterHours := receive("9108", "closed-hours")
	assigned(afterHours, "")
	fallbacks(afterHours, 1)
	if err := s.processEvent(ctx, accept("9109", "expired-window", time.Now().Add(-25*time.Hour))); err != nil {
		t.Fatal(err)
	}
	expired := routingValue[string](t, s, `SELECT c.id FROM conversations c JOIN contacts p ON c.contact_id=p.id WHERE c.workspace_id=$1 AND p.phone='9109'`, wid)
	fallbacks(expired, 0)
	policy.Mode, policy.WorkingHours = routingQueue, nil
	owner.request("PUT", path, policy, 200)
	queued := receive("9199", "team-queue")
	assigned(queued, "")
	fallbacks(queued, 0)

	var specialist map[string]string
	if err := json.Unmarshal(owner.request("POST", base+"/teams", map[string]string{"name": "Specialists"}, 201), &specialist); err != nil {
		t.Fatal(err)
	}
	execRouting(t, s, `INSERT INTO team_members VALUES($1,$2,$3)`, wid, specialist["id"], adminID)
	for _, client := range []*testClient{agent, second} {
		client.request("PATCH", base+"/availability", map[string]bool{"available": true}, 204)
	}
	policy.WorkingHours, policy.Mode = nil, routingLeast
	owner.request("PUT", base+"/teams/"+specialist["id"]+"/routing", policy, 200)
	owner.request("PATCH", conversation(secondChat), map[string]string{"team_id": specialist["id"], "status": "closed"}, 204)
	receive("9103", "specialist-reopen")
	assigned(secondChat, adminID)

	execRouting(t, s, `UPDATE conversations SET status='closed' WHERE workspace_id=$1`, wid)
	owner.request("PATCH", conversation(secondChat), map[string]string{
		"status": "open", "assigned_to": order[0],
	}, 204)
	policy.IncludeAdmins, policy.Capacity = false, 1
	admin.request("PUT", path, policy, 200)
	assigned(receive("9210", "workspace-capacity"), order[1])
	execRouting(t, s, `UPDATE conversations SET status='closed' WHERE workspace_id=$1`, wid)
	events := []string{
		accept("9110", "capacity-a", time.Now()), accept("9111", "capacity-b", time.Now()), accept("9112", "capacity-c", time.Now()),
	}
	results := make(chan error, len(events))
	for _, id := range events {
		go func() { results <- s.processEvent(ctx, id) }()
	}
	for range events {
		if err := <-results; err != nil {
			t.Fatal(err)
		}
	}
	for _, user := range order {
		if got := routingValue[int](t, s, `SELECT count(*) FROM conversations WHERE workspace_id=$1 AND assigned_to=$2 AND status='open'`, wid, user); got != 1 {
			t.Fatalf("capacity under concurrency: %s has %d open", user, got)
		}
	}
	if got := routingValue[int](t, s, `SELECT count(*) FROM conversations WHERE workspace_id=$1 AND status='open' AND assigned_to IS NULL`, wid); got != 1 {
		t.Fatalf("capacity overflow should queue one chat, got %d", got)
	}
	policy.Capacity = 0
	owner.request("PUT", path, policy, 200)
	assigned(receive("9113", "least-tie"), order[0])
	assigned(receive("9114", "least-lower-count"), order[1])

	policy.Mode, policy.TimeoutSeconds = routingRotation, 60
	owner.request("PUT", path, policy, 200)
	currentAttempt := func(id string) routingTimeoutArgs {
		t.Helper()
		args := routingTimeoutArgs{Workspace: wid, Conversation: id}
		if err := pool.QueryRow(ctx, `SELECT cycle_id,cardinality(tried) FROM conversation_routing WHERE conversation_id=$1`, id).
			Scan(&args.Cycle, &args.Turn); err != nil {
			t.Fatal(err)
		}
		return args
	}
	fire := func(args routingTimeoutArgs) {
		t.Helper()
		if err := (&routingTimeoutWorker{s: s}).Work(ctx, &river.Job[routingTimeoutArgs]{Args: args}); err != nil {
			t.Fatal(err)
		}
	}
	timed := receive("9115", "timed")
	turn1 := currentAttempt(timed)
	if got := routingValue[int](t, s, `SELECT count(*) FROM river_job WHERE kind='support_routing_timeout' AND state='scheduled'
		AND args->>'conversation'=$1 AND scheduled_at>now()`, timed); got != 1 {
		t.Fatalf("expected one scheduled timeout, got %d", got)
	}
	owner.request("POST", conversation(timed)+"/messages", map[string]any{"note": true, "body": "Internal note", "client_key": "timed-note"}, 201)
	execRouting(t, s, `INSERT INTO messages(workspace_id,conversation_id,direction,state,body) VALUES($1,$2,'outbound','sent','Automated reply')`, wid, timed)
	before := routingValue[string](t, s, `SELECT assigned_to FROM conversations WHERE id=$1`, timed)
	fire(turn1)
	after := routingValue[string](t, s, `SELECT assigned_to FROM conversations WHERE id=$1`, timed)
	if before == after {
		t.Fatal("timeout should hand off to a different teammate after a note and automated reply")
	}
	turn2 := currentAttempt(timed)
	if turn2.Turn != 2 {
		t.Fatalf("expected second turn, got %d", turn2.Turn)
	}
	fire(turn1)
	assigned(timed, after)
	fire(turn2)
	fire(turn2)
	assigned(timed, "")
	fallbacks(timed, 1)

	for i, scenario := range []struct {
		name   string
		method string
		suffix string
		body   any
		status int
	}{
		{"reply", "POST", "/messages", map[string]string{"body": "Human reply", "client_key": "human-reply"}, 201},
		{"manual assignment", "PATCH", "", map[string]string{"assigned_to": agentID}, 204},
		{"auto assign", "PATCH", "", map[string]bool{"auto": true}, 204},
		{"team change", "PATCH", "", map[string]string{"team_id": specialist["id"]}, 204},
		{"close", "PATCH", "", map[string]string{"status": "closed"}, 204},
	} {
		t.Run(scenario.name, func(t *testing.T) {
			// Use a fresh phone and message for each independently cancelled cycle.
			phone := fmt.Sprint(9200 + i)
			id := receive(phone, "cancel-"+scenario.name)
			attempt := currentAttempt(id)
			owner.request(scenario.method, conversation(id)+scenario.suffix, scenario.body, scenario.status)
			fire(attempt)
			if routingValue[bool](t, s, `SELECT EXISTS(SELECT 1 FROM conversation_routing WHERE conversation_id=$1)`, id) {
				t.Fatal("routing timer should be cancelled")
			}
			fallbacks(id, 0)
			if scenario.name == "close" {
				receive(phone, "reopen-after-cancel")
				fresh := currentAttempt(id)
				fire(attempt)
				if got := currentAttempt(id); got != fresh || got.Cycle == attempt.Cycle {
					t.Fatalf("old cycle changed the reopened conversation: %+v", got)
				}
			}
		})
	}
}

func routingValue[T any](t *testing.T, s *Server, query string, args ...any) T {
	t.Helper()
	var value T
	if err := s.Pool.QueryRow(context.Background(), query, args...).Scan(&value); err != nil {
		t.Fatal(err)
	}
	return value
}

func execRouting(t *testing.T, s *Server, query string, args ...any) {
	t.Helper()
	if _, err := s.Pool.Exec(context.Background(), query, args...); err != nil {
		t.Fatal(err)
	}
}

func routingEnvelope(phoneID, phone, key string, at time.Time) []byte {
	return envelop(map[string]any{
		"metadata": map[string]string{"phone_number_id": phoneID},
		"messages": []any{map[string]any{
			"id": "fake.routing." + key, "from": phone, "type": "text", "timestamp": fmt.Sprint(at.Unix()),
			"text": map[string]string{"body": "Incoming routing test"},
		}},
	})
}
