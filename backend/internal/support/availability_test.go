package support

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

func TestNextShift(t *testing.T) {
	ist, _ := time.LoadLocation("Asia/Kolkata")
	at := func(d, h int) time.Time { return time.Date(2026, 12, d, h, 0, 0, 0, ist) } // 21 is a Monday
	for _, c := range []struct{ now, want time.Time }{
		{at(21, 7), at(21, 9)},  // before today's shift
		{at(21, 14), at(22, 9)}, // during a shift
		{at(26, 19), at(28, 9)}, // Saturday evening skips Sunday
	} {
		got, ok := nextShift(defaultHours(), ist, c.now)
		if !ok || !got.Equal(c.want) {
			t.Fatalf("%v: got %v", c.now, got)
		}
	}
	if _, ok := nextShift(nil, ist, at(21, 7)); ok {
		t.Fatal("always-available members have no shift")
	}
}

func TestShiftStartAndValidHours(t *testing.T) {
	ist, _ := time.LoadLocation("Asia/Kolkata")
	monday := time.Date(2026, 12, 21, 14, 0, 0, 0, ist)
	if got := shiftStart(defaultHours(), ist, monday); !got.Equal(time.Date(2026, 12, 21, 9, 0, 0, 0, ist)) {
		t.Fatal("shift start", got)
	}
	if !shiftStart(defaultHours(), ist, monday.Add(6*time.Hour)).IsZero() || !shiftStart(nil, ist, monday).IsZero() {
		t.Fatal("no shift outside hours or without hours")
	}
	for name, c := range map[string]struct {
		hours []routingWindow
		valid bool
	}{
		"always":   {nil, true},
		"default":  {defaultHours(), true},
		"no days":  {[]routingWindow{}, false},
		"backward": {[]routingWindow{{1, 600, 600}}, false},
		"overlap":  {[]routingWindow{{1, 540, 600}, {1, 599, 610}}, false},
		"bad day":  {[]routingWindow{{7, 540, 600}}, false},
	} {
		if got := validHours(c.hours) == ""; got != c.valid {
			t.Fatal(name, "valid =", got)
		}
	}
}

func TestMemberAvailable(t *testing.T) {
	pool := database(t)
	ctx := context.Background()
	var workspace, user string
	if err := pool.QueryRow(ctx, `INSERT INTO workspaces(name,profile) VALUES('Hours','{"timezone":"Asia/Kolkata"}') RETURNING id`).Scan(&workspace); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO users(email,password_hash) VALUES('hours@example.test','x') RETURNING id`).Scan(&user); err != nil {
		t.Fatal(err)
	}
	raw, _ := json.Marshal(defaultHours())
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role,work_hours) VALUES($1,$2,'hours@example.test','agent',$3)`, workspace, user, raw); err != nil {
		t.Fatal(err)
	}
	ist, _ := time.LoadLocation("Asia/Kolkata")
	at := func(d, h int) time.Time { return time.Date(2026, 12, d, h, 0, 0, 0, ist) } // 21 is a Monday
	check := func(step string, when time.Time, want bool) {
		t.Helper()
		var got bool
		if err := pool.QueryRow(ctx, `SELECT member_available($1,$2,$3)`, workspace, user, when).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Fatalf("%s: available=%v", step, got)
		}
	}
	set := func(query string) {
		t.Helper()
		if _, err := pool.Exec(ctx, query); err != nil {
			t.Fatal(err)
		}
	}
	check("opening", at(21, 9), true)
	check("closing", at(21, 18), false)
	check("sunday", at(27, 12), false)
	set(`UPDATE workspace_members SET offline_until='2026-12-22T06:30:00Z'`) // Tuesday noon IST
	check("offline", at(22, 10), false)
	check("back", at(22, 13), true)
	set(`UPDATE workspace_members SET offline_until=NULL, work_hours=NULL`)
	check("always", at(27, 3), true)
	raw, _ = json.Marshal([]routingWindow{{1, 540, 600}})
	if _, err := pool.Exec(ctx, `UPDATE workspace_members SET work_hours=$1`, raw); err != nil {
		t.Fatal(err)
	}
	set(`UPDATE workspaces SET profile='{"timezone":"Not/AZone"}'`)
	check("bad zone is UTC", time.Date(2026, 12, 21, 9, 30, 0, 0, time.UTC), true)
	var unknown bool
	if err := pool.QueryRow(ctx, `SELECT member_available($1,gen_random_uuid(),now())`, workspace).Scan(&unknown); err != nil || unknown {
		t.Fatal("unknown member available", err)
	}
}

// offlineForAWhile is the request someone without shifts has to send.
func offlineForAWhile() map[string]any {
	return map[string]any{"available": false, "until": time.Now().Add(240 * time.Hour)}
}

func TestAvailabilityAPI(t *testing.T) {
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
	owner.login("status-owner@example.test")
	wid := owner.workspace("Status")
	base := "/api/v1/workspaces/" + wid
	agent := &testClient{t: t, url: server.URL}
	agent.login("status-agent@example.test")
	var user identity.User
	json.Unmarshal(agent.request("GET", "/api/v1/auth/session", nil, 200), &user)
	// One short shift, a few days from now, so the agent is off shift today.
	day := time.Now().UTC().AddDate(0, 0, 3)
	hours := []routingWindow{{int(day.Weekday()), 600, 660}}
	raw, _ := json.Marshal(hours)
	if _, err := pool.Exec(ctx, `INSERT INTO workspace_members(workspace_id,user_id,email,role,work_hours) VALUES($1,$2,$3,'agent',$4)`,
		wid, user.ID, user.Email, raw); err != nil {
		t.Fatal(err)
	}
	until := func(email string) string {
		t.Helper()
		var v string
		if err := pool.QueryRow(ctx, `SELECT CASE WHEN offline_until IS NULL THEN 'online' WHEN NOT isfinite(offline_until) THEN 'infinity'
			ELSE to_char(offline_until AT TIME ZONE 'UTC','YYYY-MM-DD HH24:MI') END
			FROM workspace_members WHERE workspace_id=$1 AND email=$2`, wid, email).Scan(&v); err != nil {
			t.Fatal(err)
		}
		return v
	}
	path := base + "/availability"
	agent.request("PATCH", path, map[string]any{"available": false}, 204)
	want := time.Date(day.Year(), day.Month(), day.Day(), 10, 0, 0, 0, time.UTC).Format("2006-01-02 15:04")
	if got := until(user.Email); got != want {
		t.Fatalf("next shift: %s want %s", got, want)
	}
	if until("status-owner@example.test") != "online" {
		t.Fatal("changed someone else")
	}
	later := time.Now().UTC().Add(48 * time.Hour).Truncate(time.Minute)
	agent.request("PATCH", path, map[string]any{"available": false, "until": later}, 204)
	if got := until(user.Email); got != later.Format("2006-01-02 15:04") {
		t.Fatal("chosen time", got)
	}
	agent.request("PATCH", path, map[string]any{"available": false, "until": time.Now().Add(-time.Minute)}, 400)
	agent.request("PATCH", path, map[string]any{"available": true, "until": later}, 400)
	// Going online outside hours clears the offline time but not the schedule.
	agent.request("PATCH", path, map[string]any{"available": true}, 204)
	var online bool
	if err := pool.QueryRow(ctx, `SELECT member_available($1,$2,now())`, wid, user.ID).Scan(&online); err != nil || online {
		t.Fatal("available outside hours", err)
	}
	var offline bool
	if err := pool.QueryRow(ctx, `SELECT coalesce(offline_until>now(),false) FROM workspace_members WHERE workspace_id=$1 AND user_id=$2`, wid, user.ID).Scan(&offline); err != nil || offline {
		t.Fatal("still offline", err)
	}
	// Without shifts there is no next one to return at, so a time is required.
	owner.request("PATCH", path, map[string]any{"available": false}, 400)
	if until("status-owner@example.test") != "online" {
		t.Fatal("rejected request changed status")
	}
	owner.request("PATCH", path, offlineForAWhile(), 204)
	other := owner.workspace("Other status")
	agent.request("PATCH", "/api/v1/workspaces/"+other+"/availability", map[string]any{"available": false}, 403)
}
