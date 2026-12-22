package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sort"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestRoutingDefaultsAndSweep(t *testing.T) {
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
	owner.login("sweep-owner@example.test")
	wid := owner.workspace("Sweep")
	base := "/api/v1/workspaces/" + wid
	owner.request("PUT", base+"/connection", map[string]string{"mode": "fake"}, 204)
	ownerID := routingValue[string](t, s, `SELECT user_id FROM workspace_members WHERE workspace_id=$1 AND role='owner'`, wid)
	team := routingValue[string](t, s, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, wid)
	path := base + "/teams/" + team + "/routing"

	receive := func(phone, key string) string {
		t.Helper()
		var event string
		payload := routingEnvelope("fake-"+wid, phone, key, time.Now())
		if err := pool.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES(gen_random_uuid()::text,$1) RETURNING id`, payload).Scan(&event); err != nil {
			t.Fatal(err)
		}
		if err := s.processEvent(ctx, event); err != nil {
			t.Fatal(err)
		}
		return routingValue[string](t, s, `SELECT c.id FROM conversations c JOIN contacts p ON (c.workspace_id,c.contact_id)=(p.workspace_id,p.id)
			WHERE c.workspace_id=$1 AND p.phone=$2`, wid, phone)
	}
	assignee := func(id string) string {
		t.Helper()
		return routingValue[string](t, s, `SELECT coalesce(assigned_to::text,'') FROM conversations WHERE id=$1`, id)
	}
	assigned := func(step, id, want string) {
		t.Helper()
		if got := assignee(id); got != want {
			t.Fatalf("%s: assignee %q, want %q", step, got, want)
		}
	}
	sweep := func(after time.Duration) {
		t.Helper()
		if err := s.sweepRouting(ctx, time.Now().Add(after)); err != nil {
			t.Fatal(err)
		}
	}
	closeAll := func() {
		t.Helper()
		execRouting(t, s, `UPDATE conversations SET status='closed' WHERE workspace_id=$1`, wid)
	}
	available := func(user string, value bool) {
		t.Helper()
		execRouting(t, s, `UPDATE workspace_members SET offline_until=CASE WHEN $3 THEN NULL ELSE 'infinity'::timestamptz END WHERE workspace_id=$1 AND user_id=$2`, wid, user, value)
	}

	var defaults routingSettings
	if err := json.Unmarshal(owner.request("GET", path, nil, 200), &defaults); err != nil {
		t.Fatal(err)
	}
	if defaults.Mode != routingRotation || defaults.TimeoutSeconds != 3600 {
		t.Fatalf("unexpected defaults: %+v", defaults)
	}

	// A team with no agents routes to the owner, and a lone person keeps the chat.
	alone := receive("9301", "alone")
	assigned("owner only", alone, ownerID)
	sweep(2 * time.Hour)
	assigned("nobody else to take it", alone, ownerID)
	closeAll()

	member := func(email string) (*testClient, string) {
		t.Helper()
		client := &testClient{t: t, url: server.URL}
		client.login(email)
		var u identity.User
		if err := json.Unmarshal(client.request("GET", "/api/v1/auth/session", nil, 200), &u); err != nil {
			t.Fatal(err)
		}
		execRouting(t, s, `INSERT INTO workspace_members(workspace_id,user_id,email,role,available)
			VALUES($1,$2,$3,'agent',true)`, wid, u.ID, email)
		execRouting(t, s, `INSERT INTO team_members VALUES($1,$2,$3) ON CONFLICT DO NOTHING`, wid, team, u.ID)
		return client, u.ID
	}
	_, a := member("sweep-a@example.test")
	_, b := member("sweep-b@example.test")
	order := []string{a, b}
	sort.Strings(order)
	other := func(id string) string {
		if id == a {
			return b
		}
		return a
	}

	// First reply: nothing before an hour, then rounds repeat until answered.
	chat := receive("9302", "first")
	first := assignee(chat)
	if first != a && first != b {
		t.Fatalf("agents take priority over the owner, got %q", first)
	}
	sweep(59 * time.Minute)
	assigned("before timeout", chat, first)
	sweep(61 * time.Minute)
	assigned("after timeout", chat, other(first))
	sweep(61 * time.Minute)
	assigned("second round", chat, first)

	// A reply stops the timer; an unanswered follow-up starts it again.
	owner.request("POST", base+"/conversations/"+chat+"/messages", map[string]string{"body": "Hello", "client_key": "sweep-reply"}, 201)
	sweep(3 * time.Hour)
	assigned("answered", chat, first)
	receive("9302", "follow-up")
	sweep(61 * time.Minute)
	assigned("follow-up timeout", chat, other(first))

	// Manual assignment holds until the customer writes again.
	picked := other(assignee(chat))
	owner.request("PATCH", base+"/conversations/"+chat, map[string]string{"assigned_to": picked}, 204)
	sweep(3 * time.Hour)
	assigned("manual hold", chat, picked)
	receive("9302", "after-manual")
	sweep(61 * time.Minute)
	assigned("after manual", chat, other(picked))

	// Taking a chat off someone by hand holds it until the customer writes again.
	owner.request("PATCH", base+"/conversations/"+chat, map[string]string{"assigned_to": ""}, 204)
	sweep(2 * time.Minute)
	assigned("manual unassign hold", chat, "")
	receive("9302", "after-unassign")
	sweep(2 * time.Minute)
	if assignee(chat) == "" {
		t.Fatal("a new customer message should end the hold")
	}

	// No free reply is possible after 24 hours, so rotation stops.
	last := assignee(chat)
	sweep(25 * time.Hour)
	assigned("window closed", chat, last)
	closeAll()

	// Unassigned chats are handed out oldest first once someone is available.
	available(a, false)
	available(b, false)
	policy := defaults
	policy.Capacity = 1
	owner.request("PUT", path, policy, 200)
	older := receive("9303", "older")
	newer := receive("9304", "newer")
	assigned("nobody available", older, "")
	available(a, true)
	sweep(0)
	assigned("oldest first", older, a)
	assigned("capacity", newer, "")
	closeAll()
	available(b, true)

	// Outside hours a chat waits; at opening it returns to its previous agent.
	policy.Capacity = 0
	owner.request("PUT", path, policy, 200)
	returning := receive("9305", "returning")
	previous := assignee(returning)
	execRouting(t, s, `UPDATE conversations SET assigned_to=NULL WHERE id=$1`, returning)
	target := time.Now().UTC().Add(3 * time.Hour)
	minute := target.Hour()*60 + target.Minute()
	hours, _ := json.Marshal([]routingWindow{{int(target.Weekday()), max(minute-10, 0), min(minute+180, 1440)}})
	setHours := func(value any) {
		t.Helper()
		execRouting(t, s, `UPDATE workspace_members SET work_hours=$2 WHERE workspace_id=$1 AND role='agent'`, wid, value)
	}
	setHours(hours)
	execRouting(t, s, `UPDATE workspaces SET profile=jsonb_set(profile,'{timezone}','"UTC"') WHERE id=$1`, wid)
	owner.request("PUT", path, policy, 200)
	sweep(0)
	assigned("closed", returning, "")
	if err := s.sweepRouting(ctx, target); err != nil {
		t.Fatal(err)
	}
	assigned("previous agent", returning, previous)
	if minute > 60 && minute < 1200 {
		// The hour restarts at opening, not when the message arrived.
		sweep(3*time.Hour + 30*time.Minute)
		assigned("timer restarts at opening", returning, previous)
		sweep(3*time.Hour + 55*time.Minute)
		assigned("timeout after opening", returning, other(previous))
	}
	closeAll()

	// A chat stays with an agent who has gone offline.
	setHours(nil)
	held := receive("9307", "held")
	holder := assignee(held)
	available(holder, false)
	sweep(3 * time.Hour)
	assigned("offline assignee keeps the chat", held, holder)
	// The timer restarts when they come back.
	execRouting(t, s, `UPDATE workspace_members SET offline_until=$3 WHERE workspace_id=$1 AND user_id=$2`,
		wid, holder, time.Now().Add(3*time.Hour))
	sweep(3*time.Hour + 30*time.Minute)
	assigned("just back", held, holder)
	sweep(4*time.Hour + 5*time.Minute)
	assigned("unanswered after returning", held, other(holder))
	closeAll()

	// A chat nobody could take is still handed out after the reply window.
	available(a, false)
	available(b, false)
	waited := receive("9308", "waited")
	assigned("nobody to take it", waited, "")
	available(a, true)
	sweep(40 * time.Hour)
	assigned("assigned after a weekend", waited, a)
	available(b, true)
	closeAll()

	// A team queue is left for people to pick up.
	policy.Mode, policy.TimeoutSeconds = routingQueue, 0
	owner.request("PUT", path, policy, 200)
	queued := receive("9306", "queued")
	sweep(0)
	assigned("queue", queued, "")
}
