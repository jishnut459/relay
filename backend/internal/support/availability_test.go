package support

import (
	"context"
	"encoding/json"
	"testing"
	"time"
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
