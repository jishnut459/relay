package support

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"
	_ "time/tzdata"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
)

const (
	routingDisabled = "disabled"
	routingQueue    = "team_queue"
	routingRotation = "round_robin"
	routingLeast    = "least_open"
)

type routingWindow struct {
	Day   int `json:"day"`
	Start int `json:"start"`
	End   int `json:"end"`
}

type routingSettings struct {
	Mode           string          `json:"mode"`
	IncludeAdmins  bool            `json:"include_admins"`
	SkipAway       bool            `json:"skip_away"`
	Capacity       int             `json:"capacity"`
	RetainAssignee bool            `json:"retain_assignee"`
	TimeoutSeconds int             `json:"timeout_seconds"`
	WorkingHours   []routingWindow `json:"working_hours"`
	NoAgentReply   string          `json:"no_agent_reply"`
}

func defaultRouting() routingSettings {
	return routingSettings{Mode: routingDisabled, SkipAway: true}
}

func (r routingSettings) validationError() string {
	switch r.Mode {
	case routingDisabled, routingQueue, routingRotation, routingLeast:
	default:
		return "Choose a routing mode"
	}
	if r.Capacity < 0 || r.Capacity > 10000 {
		return "Capacity must be between 0 and 10000"
	}
	if r.TimeoutSeconds < 0 || r.TimeoutSeconds > 86400 || (r.TimeoutSeconds > 0 && r.Mode != routingRotation) {
		return "A timeout of up to 86400 seconds requires round robin"
	}
	if len(r.NoAgentReply) > 4096 || strings.ContainsRune(r.NoAgentReply, 0) {
		return "No-agent reply must be at most 4096 bytes and contain valid text"
	}
	if len(r.WorkingHours) > 42 {
		return "Choose at most 42 working-hours intervals"
	}
	for i, window := range r.WorkingHours {
		if window.Day < 0 || window.Day > 6 || window.Start < 0 || window.End > 1440 || window.Start >= window.End {
			return "Choose a day and a working-hours interval within that day"
		}
		for _, previous := range r.WorkingHours[:i] {
			if previous.Day == window.Day && previous.Start < window.End && window.Start < previous.End {
				return "Working-hours intervals cannot overlap"
			}
		}
	}
	return ""
}

func (r routingSettings) withinHours(now time.Time, timezone string) bool {
	if r.WorkingHours == nil {
		return true
	}
	loc, err := time.LoadLocation(timezone)
	if err != nil || timezone == "Local" {
		loc = time.UTC
	}
	local := now.In(loc)
	minute := local.Hour()*60 + local.Minute()
	for _, window := range r.WorkingHours {
		if int(local.Weekday()) == window.Day && window.Start <= minute && minute < window.End {
			return true
		}
	}
	return false
}

func lockWorkspace(ctx context.Context, tx pgx.Tx, workspace string) error {
	// Compatible with foreign-key checks from status and delivery transactions.
	_, err := tx.Exec(ctx, `SELECT id FROM workspaces WHERE id=$1 FOR NO KEY UPDATE`, workspace)
	return err
}

func readRouting(ctx context.Context, db interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, workspace, team string) (routingSettings, string, error) {
	settings := defaultRouting()
	var raw []byte
	var cursor string
	err := db.QueryRow(ctx, `SELECT r.settings,coalesce(r.cursor_user_id::text,'')
		FROM teams t LEFT JOIN team_routing r ON (r.workspace_id,r.team_id)=(t.workspace_id,t.id)
		WHERE t.workspace_id=$1 AND t.id=$2`, workspace, team).Scan(&raw, &cursor)
	if err == nil && raw != nil {
		err = json.Unmarshal(raw, &settings)
	}
	return settings, cursor, err
}

func (s *Server) teamRouting(w http.ResponseWriter, r *http.Request, a actor) {
	team := r.PathValue("team")
	if !uuid(team) {
		problem(w, 404, "Team not found")
		return
	}
	ctx := r.Context()
	if r.Method == http.MethodGet {
		settings, _, err := readRouting(ctx, s.Pool, a.Workspace, team)
		if err == pgx.ErrNoRows {
			problem(w, 404, "Team not found")
		} else if !fail(w, err) {
			respond(w, 200, settings)
		}
		return
	}

	settings := defaultRouting()
	if !decode(w, r, &settings) {
		return
	}
	settings.NoAgentReply = strings.TrimSpace(settings.NoAgentReply)
	if msg := settings.validationError(); msg != "" {
		problem(w, 400, msg)
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(ctx)
	raw, err := json.Marshal(settings)
	if fail(w, err) {
		return
	}
	tag, err := tx.Exec(ctx, `INSERT INTO team_routing(workspace_id,team_id,settings)
		SELECT workspace_id,id,$3 FROM teams WHERE workspace_id=$1 AND id=$2
		ON CONFLICT(workspace_id,team_id) DO UPDATE SET settings=excluded.settings`, a.Workspace, team, raw)
	if fail(w, err) {
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 404, "Team not found")
		return
	}
	if fail(w, tx.Commit(ctx)) {
		return
	}
	respond(w, 200, settings)
}

type routingChat struct {
	workspace, id, team, assignee string
	botHandled                    bool
}

type routingPolicy struct {
	routingSettings
	team, cursor, timezone string
}

func loadRoutingPolicy(ctx context.Context, tx pgx.Tx, chat routingChat) (routingPolicy, error) {
	team := chat.team
	var timezone string
	err := tx.QueryRow(ctx, `SELECT coalesce(profile->>'timezone','UTC'),
		coalesce(nullif($2,''),(SELECT id::text FROM teams WHERE workspace_id=$1 AND is_default),'')
		FROM workspaces WHERE id=$1`, chat.workspace, team).Scan(&timezone, &team)
	if err != nil || team == "" {
		return routingPolicy{routingSettings: defaultRouting()}, err
	}
	settings, cursor, err := readRouting(ctx, tx, chat.workspace, team)
	return routingPolicy{settings, team, cursor, timezone}, err
}

// Workspace serialization keeps the load count and rotation stable until commit.
func (p routingPolicy) pick(ctx context.Context, tx pgx.Tx, chat routingChat, tried []string, retain bool) (string, error) {
	if tried == nil {
		tried = []string{}
	}
	var assignee string
	err := tx.QueryRow(ctx, `SELECT m.user_id
		FROM team_members tm JOIN workspace_members m USING(workspace_id,user_id)
		CROSS JOIN LATERAL (SELECT count(*) AS open_chats FROM conversations c
			WHERE c.workspace_id=m.workspace_id AND c.assigned_to=m.user_id AND c.status='open' AND c.id<>$3) load
		WHERE tm.workspace_id=$1 AND tm.team_id=$2
			AND ($4 OR m.role='agent') AND (NOT $5 OR m.available)
			AND ($6=0 OR load.open_chats<$6)
			AND m.user_id::text<>ALL($7::text[])
		ORDER BY ($8 AND m.user_id::text=$9) DESC,
			CASE WHEN $10 THEN load.open_chats END,
			CASE WHEN NOT $10 THEN m.user_id>NULLIF($11,'')::uuid END DESC NULLS LAST,
			m.user_id
		LIMIT 1`, chat.workspace, p.team, chat.id, p.IncludeAdmins, p.SkipAway, p.Capacity, tried,
		retain, chat.assignee, p.Mode == routingLeast, p.cursor).Scan(&assignee)
	if err == pgx.ErrNoRows {
		return "", nil
	}
	return assignee, err
}

func (s *Server) routeInbound(ctx context.Context, tx pgx.Tx, chat routingChat, cycle string, first, reopened bool, timestamp time.Time) error {
	team, assignee := chat.team, chat.assignee
	var reason string
	var fallback bool
	var policy routingPolicy
	if first || reopened {
		var err error
		policy, err = loadRoutingPolicy(ctx, tx, chat)
		if err != nil {
			return err
		}
		if policy.Mode != routingDisabled {
			team, assignee = policy.team, ""
			switch {
			case !policy.withinHours(time.Now(), policy.timezone):
				reason, fallback = "outside working hours", true
			case policy.Mode == routingQueue:
				reason = "team queue"
			default:
				retain := reopened && policy.RetainAssignee
				assignee, err = policy.pick(ctx, tx, chat, nil, retain)
				if err != nil {
					return err
				}
				switch {
				case assignee == "":
					reason, fallback = "no eligible teammate with capacity", true
				case retain && assignee == chat.assignee:
					reason = "retained assignee on reopen"
				case policy.Mode == routingRotation:
					reason = "round robin"
				default:
					reason = "least open chats"
				}
			}
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE conversations SET unread=unread+CASE WHEN $6 THEN 0 ELSE 1 END,status='open',
		last_inbound=greatest(last_inbound,$3),updated_at=now(),team_id=nullif($4,'')::uuid,
		assigned_to=nullif($5,'')::uuid WHERE workspace_id=$1 AND id=$2`,
		chat.workspace, chat.id, timestamp, team, assignee, chat.botHandled); err != nil {
		return err
	}
	if reason == "" {
		return nil
	}
	if err := s.auditRouting(ctx, tx, chat, assignee, reason); err != nil {
		return err
	}
	if fallback && chat.botHandled {
		return nil
	}
	if fallback {
		return s.queueNoAgentReply(ctx, tx, chat, cycle, policy.NoAgentReply)
	}
	if policy.Mode == routingRotation && assignee != "" {
		if reason == "round robin" {
			if err := advanceRotation(ctx, tx, chat.workspace, team, assignee); err != nil {
				return err
			}
		}
		if policy.TimeoutSeconds > 0 {
			return s.scheduleRouting(ctx, tx, chat, cycle, []string{assignee}, policy.TimeoutSeconds)
		}
	}
	return nil
}

func advanceRotation(ctx context.Context, tx pgx.Tx, workspace, team, assignee string) error {
	_, err := tx.Exec(ctx, `UPDATE team_routing SET cursor_user_id=$3 WHERE workspace_id=$1 AND team_id=$2`, workspace, team, assignee)
	return err
}

func (s *Server) auditRouting(ctx context.Context, tx pgx.Tx, chat routingChat, assignee, reason string) error {
	return s.auditAssignment(ctx, tx, chat.workspace, chat.id, chat.assignee, assignee, "", "automatic routing", reason)
}

func (s *Server) queueNoAgentReply(ctx context.Context, tx pgx.Tx, chat routingChat, cycle, body string) error {
	if body == "" {
		return nil
	}
	var id string
	err := tx.QueryRow(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,state,body,client_key,connection_mode,connection_phone_id)
		SELECT c.workspace_id,c.id,'outbound','queued',$3,$4,cn.mode,cn.phone_id
		FROM conversations c JOIN connections cn USING(workspace_id)
		WHERE c.workspace_id=$1 AND c.id=$2 AND cn.status='connected'
			AND c.last_inbound >= clock_timestamp()-interval '24 hours'
			AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.workspace_id=$1 AND m.conversation_id=$2
				AND m.direction='outbound' AND (m.state='uncertain' OR (m.automation_id IS NOT NULL AND m.client_key LIKE 'automation:' || $5 || ':%')))
		ON CONFLICT(workspace_id,client_key) DO NOTHING RETURNING id`, chat.workspace, chat.id, body, "routing:"+cycle, cycle).Scan(&id)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	return s.enqueueSend(ctx, tx, chat.workspace, chat.id, id, "")
}

type routingTimeoutArgs struct {
	Workspace    string `json:"workspace"`
	Conversation string `json:"conversation"`
	Cycle        string `json:"cycle"`
	Turn         int    `json:"turn"`
}

func (routingTimeoutArgs) Kind() string { return "support_routing_timeout" }

func cancelRouting(ctx context.Context, tx pgx.Tx, workspace, conversation string) error {
	_, err := tx.Exec(ctx, `DELETE FROM conversation_routing WHERE workspace_id=$1 AND conversation_id=$2`, workspace, conversation)
	return err
}

func (s *Server) scheduleRouting(ctx context.Context, tx pgx.Tx, chat routingChat, cycle string, tried []string, seconds int) error {
	_, err := tx.Exec(ctx, `INSERT INTO conversation_routing(workspace_id,conversation_id,cycle_id,tried)
		VALUES($1,$2,$3,$4::text[]::uuid[])
		ON CONFLICT(workspace_id,conversation_id) DO UPDATE SET cycle_id=excluded.cycle_id,tried=excluded.tried`,
		chat.workspace, chat.id, cycle, tried)
	if err != nil {
		return err
	}
	_, err = s.Jobs.InsertTx(ctx, tx, routingTimeoutArgs{chat.workspace, chat.id, cycle, len(tried)},
		&river.InsertOpts{ScheduledAt: time.Now().Add(time.Duration(seconds) * time.Second)})
	return err
}

type routingTimeoutWorker struct {
	river.WorkerDefaults[routingTimeoutArgs]
	s *Server
}

func (w *routingTimeoutWorker) Work(ctx context.Context, job *river.Job[routingTimeoutArgs]) error {
	s, args := w.s, job.Args
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = lockWorkspace(ctx, tx, args.Workspace); err != nil {
		return err
	}
	chat := routingChat{workspace: args.Workspace, id: args.Conversation}
	var tried []string
	err = tx.QueryRow(ctx, `SELECT coalesce(c.team_id::text,''),coalesce(c.assigned_to::text,''),r.tried::text[]
		FROM conversations c JOIN conversation_routing r ON (r.workspace_id,r.conversation_id)=(c.workspace_id,c.id)
		WHERE c.workspace_id=$1 AND c.id=$2 AND c.status='open' AND r.cycle_id=$3 AND cardinality(r.tried)=$4
		FOR UPDATE OF c`, chat.workspace, chat.id, args.Cycle, args.Turn).Scan(&chat.team, &chat.assignee, &tried)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	policy, err := loadRoutingPolicy(ctx, tx, chat)
	if err != nil {
		return err
	}
	if policy.Mode != routingRotation || policy.TimeoutSeconds == 0 {
		if err = cancelRouting(ctx, tx, chat.workspace, chat.id); err != nil {
			return err
		}
		return tx.Commit(ctx)
	}
	var next string
	reason := "round-robin timeout outside working hours"
	if policy.withinHours(time.Now(), policy.timezone) {
		next, err = policy.pick(ctx, tx, chat, tried, false)
		if err != nil {
			return err
		}
		reason = "round-robin timeout: no remaining eligible teammate with capacity"
		if next != "" {
			reason = "round-robin timeout handoff"
		}
	}
	if _, err = tx.Exec(ctx, `UPDATE conversations SET assigned_to=nullif($3,'')::uuid,updated_at=now()
		WHERE workspace_id=$1 AND id=$2`, chat.workspace, chat.id, next); err != nil {
		return err
	}
	if err = s.auditRouting(ctx, tx, chat, next, reason); err != nil {
		return err
	}
	if next == "" {
		if err = cancelRouting(ctx, tx, chat.workspace, chat.id); err != nil {
			return err
		}
		err = s.queueNoAgentReply(ctx, tx, chat, args.Cycle, policy.NoAgentReply)
	} else {
		if err = advanceRotation(ctx, tx, chat.workspace, policy.team, next); err != nil {
			return err
		}
		err = s.scheduleRouting(ctx, tx, chat, args.Cycle, append(tried, next), policy.TimeoutSeconds)
	}
	if err != nil {
		return err
	}
	return tx.Commit(ctx)
}
