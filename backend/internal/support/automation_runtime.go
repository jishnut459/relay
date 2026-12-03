package support

import (
	"context"
	"errors"
	"strings"
	"time"
	"unicode"

	"github.com/jackc/pgx/v5"
)

func recordAutomation(ctx context.Context, tx pgx.Tx, chat routingChat, automation, outcome, reason string) error {
	_, err := tx.Exec(ctx, `INSERT INTO automation_runs(workspace_id,automation_id,conversation_id,outcome,reason)
        VALUES($1,$2,$3,$4,$5)`, chat.workspace, automation, chat.id, outcome, reason)
	return err
}

func stopAutomation(ctx context.Context, tx pgx.Tx, workspace, chat, automation, reason string) error {
	if _, err := tx.Exec(ctx, `INSERT INTO automation_runs(workspace_id,automation_id,conversation_id,outcome,reason)
        SELECT $1,affected.automation_id,$2,'stopped',$4 FROM (
            SELECT automation_id FROM automation_sessions WHERE workspace_id=$1 AND conversation_id=$2
            UNION
            SELECT automation_id FROM messages WHERE workspace_id=$1 AND conversation_id=$2
                AND automation_id IS NOT NULL AND state IN ('queued','retrying')
        ) affected WHERE $3='' OR affected.automation_id::text=$3`, workspace, chat, automation, reason); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM automation_sessions
        WHERE workspace_id=$1 AND conversation_id=$2 AND ($3='' OR automation_id::text=$3)`, workspace, chat, automation); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE messages SET state='failed',failure=$4 WHERE workspace_id=$1 AND conversation_id=$2
        AND automation_id IS NOT NULL AND ($3='' OR automation_id::text=$3) AND state IN ('queued','retrying')`, workspace, chat, automation, reason)
	return err
}

type automationInbound struct {
	message, text, choice, contextID, phoneID string
	timestamp                                 time.Time
	opened                                    bool
}

func (s *Server) automateInbound(ctx context.Context, tx pgx.Tx, chat routingChat, in automationInbound) (bool, error) {
	var automation, version, start, promptProvider, sessionPhone string
	var prompted time.Time
	var graph automationGraph
	variables := map[string]string{}
	err := tx.QueryRow(ctx, `SELECT ast.automation_id,ast.version_id,ast.step,ast.variables,v.graph,
        coalesce(m.provider_id,''),ast.received_at,v.phone_id FROM automation_sessions ast
        JOIN automation_versions v ON (v.workspace_id,v.automation_id,v.id)=(ast.workspace_id,ast.automation_id,ast.version_id)
        JOIN messages m ON m.id=ast.prompt
        WHERE ast.workspace_id=$1 AND ast.conversation_id=$2`, chat.workspace, chat.id).
		Scan(&automation, &version, &start, &variables, &graph, &promptProvider, &prompted, &sessionPhone)
	resuming := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return false, err
	}
	if resuming && sessionPhone != in.phoneID {
		if err := stopAutomation(ctx, tx, chat.workspace, chat.id, "", "WhatsApp number changed"); err != nil {
			return false, err
		}
		resuming = false
		variables = map[string]string{}
	}
	if chat.assignee != "" && resuming {
		if err := stopAutomation(ctx, tx, chat.workspace, chat.id, "", "Agent owns this chat"); err != nil {
			return true, err
		}
		return true, s.routeInbound(ctx, tx, chat, in.message, false, false, in.timestamp)
	}
	if !resuming {
		var active bool
		err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM automations a JOIN automation_versions v
            ON (v.workspace_id,v.automation_id,v.id)=(a.workspace_id,a.id,a.live_version)
            WHERE a.workspace_id=$1 AND a.status='live' AND v.phone_id=$2)`, chat.workspace, in.phoneID).Scan(&active)
		if err != nil || !active {
			return false, err
		}
	}
	policy, err := loadRoutingPolicy(ctx, tx, chat)
	if err != nil {
		return false, err
	}
	within := policy.withinHours(in.timestamp, policy.timezone)
	if !resuming {
		rows, err := tx.Query(ctx, `SELECT a.id,v.id,v.graph FROM automations a JOIN automation_versions v
            ON (v.workspace_id,v.automation_id,v.id)=(a.workspace_id,a.id,a.live_version)
            WHERE a.workspace_id=$1 AND a.status='live' AND v.phone_id=$2
                AND (a.live_trigger<>'keyword' OR a.live_keyword=$3)
            ORDER BY CASE a.live_trigger WHEN 'keyword' THEN 1 WHEN 'after_hours' THEN 2 ELSE 3 END`,
			chat.workspace, in.phoneID, normalizeAutomationKeyword(in.text))
		if err != nil {
			return false, err
		}
		type candidate struct {
			automation, version string
			graph               automationGraph
		}
		candidates, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (c candidate, err error) {
			err = row.Scan(&c.automation, &c.version, &c.graph)
			return
		})
		if err != nil {
			return false, err
		}
		automation = ""
		for _, c := range candidates {
			if c.graph.matches(in.text, in.opened, within) {
				automation, version, graph = c.automation, c.version, c.graph
				break
			}
		}
		if automation == "" {
			return false, nil
		}
		if chat.assignee != "" {
			if err := recordAutomation(ctx, tx, chat, automation, "skipped", "Agent owns this chat"); err != nil {
				return true, err
			}
			return true, s.routeInbound(ctx, tx, chat, in.message, false, false, in.timestamp)
		}
		if in.choice != "" {
			return false, recordAutomation(ctx, tx, chat, automation, "skipped", "No active prompt for this choice")
		}
		start = graph.Start
	}
	if _, err := tx.Exec(ctx, `UPDATE conversations SET unread=unread+1,status='open',updated_at=now(),
        last_inbound=greatest(last_inbound,$3) WHERE workspace_id=$1 AND id=$2`, chat.workspace, chat.id, in.timestamp); err != nil {
		return true, err
	}
	if err := cancelAutomationFallback(ctx, tx, chat); err != nil {
		return true, err
	}
	var replies []automationReply
	if resuming {
		if in.timestamp.Before(prompted) || (in.choice != "" && (promptProvider == "" || promptProvider != in.contextID)) {
			return true, recordAutomation(ctx, tx, chat, automation, "skipped", "Reply belongs to an earlier prompt")
		}
		replies = []automationReply{{Text: in.text, Choice: in.choice}}
	}
	trace := graph.evaluate(start, resuming, within, variables, replies)
	var prompt string
	for _, output := range trace.Outputs {
		id, err := s.queueAutomationReply(ctx, tx, chat, in, automation, output)
		if errors.Is(err, pgx.ErrNoRows) {
			trace.Outcome = "send_ineligible"
			break
		}
		if err != nil {
			return true, err
		}
		if output.Step == trace.Waiting {
			prompt = id
		}
	}
	if trace.Outcome == "waiting" {
		_, err = tx.Exec(ctx, `INSERT INTO automation_sessions(workspace_id,conversation_id,automation_id,version_id,step,variables,prompt,received_at)
            VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(workspace_id,conversation_id) DO UPDATE SET
            step=excluded.step,variables=excluded.variables,prompt=excluded.prompt,received_at=excluded.received_at`,
			chat.workspace, chat.id, automation, version, trace.Waiting, trace.Variables, prompt, in.timestamp)
	} else {
		_, err = tx.Exec(ctx, `DELETE FROM automation_sessions WHERE workspace_id=$1 AND conversation_id=$2`, chat.workspace, chat.id)
	}
	if err != nil {
		return true, err
	}
	if trace.Outcome == "handoff" {
		tag, err := tx.Exec(ctx, `UPDATE conversations c SET team_id=t.id FROM teams t
            WHERE (c.workspace_id,c.id)=($1,$2) AND t.workspace_id=$1 AND t.id=$3`, chat.workspace, chat.id, trace.Team)
		if err != nil {
			return true, err
		}
		if tag.RowsAffected() == 0 {
			trace.Outcome = "team_unavailable"
		}
	}
	if trace.Outcome == "ended" || trace.Outcome == "handoff" || trace.Outcome == "team_unavailable" || trace.Outcome == "send_ineligible" || trace.Outcome == "invalid_message" || trace.Outcome == "invalid_variable" {
		if trace.Outcome == "handoff" {
			chat.team = trace.Team
		}
		chat.botHandled = true
		if err := s.routeInbound(ctx, tx, chat, in.message, true, false, in.timestamp); err != nil {
			return true, err
		}
	}
	switch trace.Outcome {
	case "ended", "handoff", "waiting":
		return true, recordAutomation(ctx, tx, chat, automation, trace.Outcome, "")
	default:
		return true, recordAutomation(ctx, tx, chat, automation, "failed", trace.Outcome)
	}
}

func normalizeAutomationKeyword(value string) string {
	return strings.Map(func(r rune) rune {
		canonical := r
		for folded := unicode.SimpleFold(r); folded != r; folded = unicode.SimpleFold(folded) {
			if folded < canonical {
				canonical = folded
			}
		}
		return canonical
	}, strings.TrimSpace(value))
}

func (s *Server) queueAutomationReply(ctx context.Context, tx pgx.Tx, chat routingChat, in automationInbound, automation string, output automationOutput) (string, error) {
	var id string
	err := tx.QueryRow(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,state,body,client_key,
        connection_mode,connection_phone_id,automation_id,automation_interactive)
        SELECT c.workspace_id,c.id,'outbound','queued',$3,$4,cn.mode,cn.phone_id,$5,$6
        FROM conversations c JOIN connections cn USING(workspace_id)
        WHERE c.workspace_id=$1 AND c.id=$2 AND cn.status='connected'
          AND c.last_inbound >= clock_timestamp()-interval '24 hours'
          AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.workspace_id=$1 AND m.conversation_id=$2 AND m.state='uncertain')
        ON CONFLICT(workspace_id,client_key) DO NOTHING RETURNING id`, chat.workspace, chat.id, output.Text,
		"automation:"+in.message+":"+output.Step, automation, interactivePayload(output)).Scan(&id)
	if err != nil {
		return "", err
	}
	return id, s.enqueueSend(ctx, tx, chat.workspace, chat.id, id, "")
}

func interactivePayload(output automationOutput) map[string]any {
	if len(output.Choices) == 0 {
		return nil
	}
	payload := map[string]any{"type": "button", "body": map[string]string{"text": output.Text}}
	if output.Mode == "list" {
		rows := make([]map[string]string, 0, len(output.Choices))
		for _, c := range output.Choices {
			rows = append(rows, map[string]string{"id": c.ID, "title": strings.TrimSpace(c.Label)})
		}
		payload["type"] = "list"
		payload["action"] = map[string]any{"button": "View options", "sections": []map[string]any{{"rows": rows}}}
	} else {
		buttons := make([]map[string]any, 0, len(output.Choices))
		for _, c := range output.Choices {
			buttons = append(buttons, map[string]any{"type": "reply", "reply": map[string]string{"id": c.ID, "title": strings.TrimSpace(c.Label)}})
		}
		payload["action"] = map[string]any{"buttons": buttons}
	}
	return payload
}

func recordAutomationSendFailure(ctx context.Context, tx pgx.Tx, workspace, message string) error {
	if _, err := tx.Exec(ctx, `INSERT INTO automation_runs(workspace_id,automation_id,conversation_id,outcome,reason)
        SELECT workspace_id,automation_id,conversation_id,'failed',failure FROM messages
        WHERE workspace_id=$1 AND id=$2 AND automation_id IS NOT NULL`, workspace, message); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `DELETE FROM automation_sessions WHERE workspace_id=$1 AND prompt=$2`, workspace, message)
	return err
}

func cancelAutomationFallback(ctx context.Context, tx pgx.Tx, chat routingChat) error {
	if err := cancelRouting(ctx, tx, chat.workspace, chat.id); err != nil {
		return err
	}
	_, err := tx.Exec(ctx, `UPDATE messages SET state='failed',failure='Automation took over routing'
        WHERE workspace_id=$1 AND conversation_id=$2 AND client_key LIKE 'routing:%' AND state IN ('queued','retrying')`, chat.workspace, chat.id)
	return err
}
