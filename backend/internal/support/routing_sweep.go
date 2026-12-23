package support

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
)

// The sweep runs every minute and is the only thing that moves a waiting chat:
// it hands out unassigned chats and passes on ones left unanswered too long.

type routingSweepArgs struct{}

func (routingSweepArgs) Kind() string { return "support_routing_sweep" }

type routingSweepWorker struct {
	river.WorkerDefaults[routingSweepArgs]
	s *Server
}

func (w *routingSweepWorker) Work(ctx context.Context, _ *river.Job[routingSweepArgs]) error {
	return w.s.sweepRouting(ctx, time.Now())
}

// waitingChats lists open chats whose customer is waiting on a person, oldest
// first. The automatic no-agent message and failed sends are not answers.
// Assigned chats drop off once the 24-hour reply window has closed. Unassigned
// ones stay for a week, so a weekend of messages still reaches someone.
const waitingChats = `
SELECT c.workspace_id::text, c.id::text, coalesce(c.team_id::text,''), coalesce(c.assigned_to::text,''),
	first.id::text, first.created_at, last.created_at,
	coalesce(a.agent_id::text,''), a.happened_at, a.actor_id IS NOT NULL,
	coalesce((SELECT min(m.created_at) FROM messages m WHERE m.workspace_id=c.workspace_id AND m.conversation_id=c.id
		AND m.direction='inbound' AND m.position>=first.position AND m.created_at>a.happened_at), first.created_at)
FROM conversations c
CROSS JOIN LATERAL (
	SELECT coalesce(max(m.position),0) AS position FROM messages m
	WHERE m.workspace_id=c.workspace_id AND m.conversation_id=c.id
		AND m.direction='outbound' AND m.state<>'failed' AND coalesce(m.client_key,'') NOT LIKE 'routing:%'
) reply
CROSS JOIN LATERAL (
	SELECT m.id, m.position, m.created_at FROM messages m
	WHERE m.workspace_id=c.workspace_id AND m.conversation_id=c.id
		AND m.direction='inbound' AND NOT m.imported_history AND m.position>reply.position
	ORDER BY m.position LIMIT 1
) first
CROSS JOIN LATERAL (
	SELECT m.created_at FROM messages m
	WHERE m.workspace_id=c.workspace_id AND m.conversation_id=c.id AND m.direction='inbound'
	ORDER BY m.position DESC LIMIT 1
) last
LEFT JOIN LATERAL (
	SELECT e.agent_id, e.actor_id, e.happened_at FROM agent_report_events e
	WHERE e.workspace_id=c.workspace_id AND e.conversation_id=c.id AND e.kind='assigned'
	ORDER BY e.id DESC LIMIT 1
) a ON true
WHERE c.status='open' AND c.last_inbound > $1::timestamptz
	- CASE WHEN c.assigned_to IS NULL THEN interval '7 days' ELSE interval '24 hours' END
	-- A person who took the chat off someone keeps it unassigned until the
	-- customer writes again. Losing access or membership does not count.
	AND NOT (c.assigned_to IS NULL AND EXISTS(
		SELECT 1 FROM (SELECT e.kind, e.actor_id, e.agent_id, e.happened_at FROM agent_report_events e
			WHERE e.workspace_id=c.workspace_id AND e.conversation_id=c.id AND e.kind IN ('assigned','unassigned')
			ORDER BY e.id DESC LIMIT 1) latest
		WHERE latest.kind='unassigned' AND latest.actor_id IS NOT NULL AND latest.happened_at>=last.created_at
			AND EXISTS(SELECT 1 FROM workspace_members w WHERE w.workspace_id=c.workspace_id AND w.user_id=latest.agent_id)
			AND in_conversation_team(c.workspace_id,latest.agent_id,c.id)))
	AND ($2='' OR c.id=nullif($2,'')::uuid)
ORDER BY first.created_at, c.id`

type waitingChat struct {
	routingChat
	cycle                string
	since, lastInbound   time.Time
	previous             string
	assignedAt           *time.Time
	manual               bool
	firstAfterAssignment time.Time
}

func readWaiting(ctx context.Context, db interface {
	Query(context.Context, string, ...any) (pgx.Rows, error)
}, now time.Time, conversation string) ([]waitingChat, error) {
	rows, err := db.Query(ctx, waitingChats, now, conversation)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (waitingChat, error) {
		var w waitingChat
		var manual *bool
		err := row.Scan(&w.workspace, &w.id, &w.team, &w.assignee, &w.cycle, &w.since, &w.lastInbound,
			&w.previous, &w.assignedAt, &manual, &w.firstAfterAssignment)
		w.manual = manual != nil && *manual
		return w, err
	})
}

func (s *Server) sweepRouting(ctx context.Context, now time.Time) error {
	chats, err := readWaiting(ctx, s.Pool, now, "")
	if err != nil {
		return err
	}
	var failed error
	for _, chat := range chats {
		// One broken workspace must not stop routing for the others.
		if err := s.sweepChat(ctx, now, chat.workspace, chat.id); err != nil {
			failed = errors.Join(failed, err)
		}
	}
	return failed
}

func (s *Server) sweepChat(ctx context.Context, now time.Time, workspace, conversation string) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if err = lockWorkspace(ctx, tx, workspace); err != nil {
		return err
	}
	// Read again under the lock: a reply or manual change may have just landed.
	chats, err := readWaiting(ctx, tx, now, conversation)
	if err != nil || len(chats) == 0 {
		return err
	}
	chat := chats[0]
	policy, err := loadRoutingPolicy(ctx, tx, chat.routingChat)
	if err != nil {
		return err
	}
	if policy.Mode != routingRotation && policy.Mode != routingLeast {
		return nil
	}
	var next, reason string
	var tried []string
	current := chat.assignee
	if current == "" {
		// Back to the agent who knows the customer, otherwise the least busy.
		choice := policy
		choice.Mode = routingLeast
		routed := chat.routingChat
		routed.assignee = chat.previous
		if next, err = choice.pick(ctx, tx, routed, nil, chat.previous != "", now); err != nil {
			return err
		}
		reason = "waiting chat assigned"
	} else {
		if policy.Mode != routingRotation || policy.TimeoutSeconds == 0 {
			return nil
		}
		since := chat.since
		if chat.assignedAt != nil {
			if chat.manual && !chat.assignedAt.Before(chat.lastInbound) {
				return nil // A person placed it after the customer last wrote.
			}
			if chat.manual && chat.assignedAt.After(since) {
				since = chat.firstAfterAssignment
			} else if chat.assignedAt.After(since) {
				since = *chat.assignedAt
			}
		}
		// Their chats wait while they are away, and the timer starts with their shift.
		var here bool
		var returned *time.Time
		if err = tx.QueryRow(ctx, `SELECT member_available($1,$2,$3),
			(SELECT CASE WHEN offline_until<=$3 THEN offline_until END FROM workspace_members WHERE workspace_id=$1 AND user_id=$2)`,
			workspace, current, now).Scan(&here, &returned); err != nil || !here {
			return err
		}
		if returned != nil && returned.After(since) {
			since = *returned
		}
		hours, loc, err := memberHours(ctx, tx, workspace, current)
		if err != nil {
			return err
		}
		if opened := shiftStart(hours, loc, now); opened.After(since) {
			since = opened
		}
		if now.Sub(since) < time.Duration(policy.TimeoutSeconds)*time.Second {
			return nil
		}
		err = tx.QueryRow(ctx, `SELECT tried::text[] FROM conversation_routing
			WHERE workspace_id=$1 AND conversation_id=$2 AND cycle_id=$3`, workspace, conversation, chat.cycle).Scan(&tried)
		if err != nil && err != pgx.ErrNoRows {
			return err
		}
		tried = append(tried, current)
		if next, err = policy.pick(ctx, tx, chat.routingChat, tried, false, now); err != nil {
			return err
		}
		if next == "" { // Everyone has had a turn: start another round.
			tried = []string{current}
			if next, err = policy.pick(ctx, tx, chat.routingChat, tried, false, now); err != nil {
				return err
			}
		}
		reason = "no reply in time"
	}
	if next == "" {
		return nil // Nobody else can take it, so it stays where it is.
	}
	if _, err = tx.Exec(ctx, `UPDATE conversations SET team_id=nullif($3,'')::uuid,assigned_to=$4,updated_at=now()
		WHERE workspace_id=$1 AND id=$2`, workspace, conversation, policy.team, next); err != nil {
		return err
	}
	if err = s.auditRouting(ctx, tx, chat.routingChat, next, reason); err != nil {
		return err
	}
	if policy.Mode == routingRotation {
		if err = advanceRotation(ctx, tx, workspace, policy.team, next); err != nil {
			return err
		}
	}
	if len(tried) > 0 {
		if _, err = tx.Exec(ctx, `INSERT INTO conversation_routing(workspace_id,conversation_id,cycle_id,tried)
			VALUES($1,$2,$3,$4::text[]::uuid[])
			ON CONFLICT(workspace_id,conversation_id) DO UPDATE SET cycle_id=excluded.cycle_id,tried=excluded.tried`,
			workspace, conversation, chat.cycle, tried); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}
