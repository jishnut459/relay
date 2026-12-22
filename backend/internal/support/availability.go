package support

import (
	"context"
	"encoding/json"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
)

// routingWindow is one stretch of a member's working hours, in minutes from
// midnight in the workspace timezone. Sunday is day 0.
type routingWindow struct {
	Day   int `json:"day"`
	Start int `json:"start"`
	End   int `json:"end"`
}

// defaultHours is Monday to Saturday, 09:00 to 18:00.
func defaultHours() []routingWindow {
	hours := make([]routingWindow, 0, 6)
	for day := 1; day <= 6; day++ {
		hours = append(hours, routingWindow{day, 540, 1080})
	}
	return hours
}

// validHours returns why hours cannot be saved. Nil means always available.
func validHours(hours []routingWindow) string {
	if hours != nil && len(hours) == 0 {
		return "Choose at least one working day"
	}
	if len(hours) > 42 {
		return "Choose at most 42 working-hours intervals"
	}
	for i, window := range hours {
		if window.Day < 0 || window.Day > 6 || window.Start < 0 || window.End > 1440 || window.Start >= window.End {
			return "Closing time must be after opening time"
		}
		for _, previous := range hours[:i] {
			if previous.Day == window.Day && previous.Start < window.End && window.Start < previous.End {
				return "Working-hours intervals cannot overlap"
			}
		}
	}
	return ""
}

func location(timezone string) *time.Location {
	loc, err := time.LoadLocation(timezone)
	if err != nil || timezone == "Local" {
		return time.UTC
	}
	return loc
}

// nextShift is the first opening after now.
func nextShift(hours []routingWindow, loc *time.Location, now time.Time) (time.Time, bool) {
	local := now.In(loc)
	var next time.Time
	for offset := 0; offset <= 7; offset++ {
		day := time.Date(local.Year(), local.Month(), local.Day()+offset, 0, 0, 0, 0, loc)
		for _, window := range hours {
			start := time.Date(day.Year(), day.Month(), day.Day(), 0, window.Start, 0, 0, loc)
			if int(day.Weekday()) == window.Day && start.After(now) && (next.IsZero() || start.Before(next)) {
				next = start
			}
		}
		if !next.IsZero() {
			return next, true
		}
	}
	return next, false
}

// shiftStart is when the running shift began, or zero outside one.
func shiftStart(hours []routingWindow, loc *time.Location, now time.Time) time.Time {
	local := now.In(loc)
	minute := local.Hour()*60 + local.Minute()
	for _, window := range hours {
		if int(local.Weekday()) == window.Day && window.Start <= minute && minute < window.End {
			return time.Date(local.Year(), local.Month(), local.Day(), 0, window.Start, 0, 0, loc)
		}
	}
	return time.Time{}
}

// memberHours reads a member's hours and the timezone they are written in.
func memberHours(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, workspace, user string) ([]routingWindow, *time.Location, error) {
	var raw []byte
	var timezone string
	err := db.QueryRow(ctx, `SELECT m.work_hours,coalesce(w.profile->>'timezone','UTC')
		FROM workspace_members m JOIN workspaces w ON w.id=m.workspace_id
		WHERE m.workspace_id=$1 AND m.user_id=$2`, workspace, user).Scan(&raw, &timezone)
	var hours []routingWindow
	if err == nil && raw != nil {
		err = json.Unmarshal(raw, &hours)
	}
	return hours, location(timezone), err
}

// availability lets a person go offline, by default until their next shift.
func (s *Server) availability(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Available bool       `json:"available"`
		Until     *time.Time `json:"until"`
	}
	if !decode(w, r, &in) {
		return
	}
	now := time.Now()
	if in.Until != nil && (in.Available || !in.Until.After(now)) {
		problem(w, 400, "Choose a time in the future")
		return
	}
	until := in.Until
	if !in.Available && until == nil {
		hours, loc, err := memberHours(r.Context(), s.Pool, a.Workspace, a.ID)
		if fail(w, err) {
			return
		}
		if next, ok := nextShift(hours, loc, now); ok {
			until = &next
		}
	}
	// No time means offline until they switch back.
	_, err := s.Pool.Exec(r.Context(), `UPDATE workspace_members
		SET offline_until=CASE WHEN $1
		-- Keep when they came back: handoff timers restart from it.
		THEN CASE WHEN offline_until>now() THEN now() ELSE offline_until END ELSE coalesce($2::timestamptz,'infinity') END
		WHERE workspace_id=$3 AND user_id=$4`, in.Available, until, a.Workspace, a.ID)
	if !fail(w, err) {
		w.WriteHeader(204)
	}
}
