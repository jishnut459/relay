package support

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type automationDraft struct {
	Status      string          `json:"status"`
	LastOutcome string          `json:"last_outcome"`
	LastReason  string          `json:"last_reason"`
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Revision    int             `json:"revision"`
	Graph       automationGraph `json:"graph"`
}

func (s *Server) registerAutomations(m *http.ServeMux) {
	const base = "/api/v1/workspaces/{workspace}/automations"
	s.route(m, "GET "+base, true, s.listAutomations)
	s.route(m, "POST "+base, true, s.saveAutomation)
	s.route(m, "GET "+base+"/{automation}", true, s.readAutomation)
	s.route(m, "PUT "+base+"/{automation}", true, s.saveAutomation)
	s.route(m, "POST "+base+"/{automation}/simulate", true, s.simulateAutomation)
	s.route(m, "POST "+base+"/{automation}/publish", true, s.publishAutomation)
	s.route(m, "POST "+base+"/{automation}/pause", true, s.pauseAutomation)
}

func (s *Server) listAutomations(w http.ResponseWriter, r *http.Request, a actor) {
	rows, err := s.Pool.Query(r.Context(), `SELECT a.id,a.name,a.revision,a.graph,a.status,coalesce(run.outcome,''),coalesce(run.reason,'') FROM automations a LEFT JOIN LATERAL (SELECT outcome,reason FROM automation_runs WHERE workspace_id=a.workspace_id AND automation_id=a.id ORDER BY id DESC LIMIT 1) run ON true WHERE a.workspace_id=$1 ORDER BY a.name,a.id`, a.Workspace)
	if fail(w, err) {
		return
	}
	drafts, err := pgx.CollectRows(rows, func(row pgx.CollectableRow) (d automationDraft, err error) {
		err = row.Scan(&d.ID, &d.Name, &d.Revision, &d.Graph, &d.Status, &d.LastOutcome, &d.LastReason)
		return
	})
	if fail(w, err) {
		return
	}
	respond(w, 200, drafts)
}

func (s *Server) automation(w http.ResponseWriter, r *http.Request, a actor) (automationDraft, bool) {
	var d automationDraft
	id := r.PathValue("automation")
	if !uuid(id) {
		problem(w, 404, "Automation not found")
		return d, false
	}
	err := s.Pool.QueryRow(r.Context(), `SELECT a.id,a.name,a.revision,a.graph,a.status,coalesce(run.outcome,''),coalesce(run.reason,'') FROM automations a LEFT JOIN LATERAL (SELECT outcome,reason FROM automation_runs WHERE workspace_id=a.workspace_id AND automation_id=a.id ORDER BY id DESC LIMIT 1) run ON true WHERE a.workspace_id=$1 AND a.id=$2`, a.Workspace, id).
		Scan(&d.ID, &d.Name, &d.Revision, &d.Graph, &d.Status, &d.LastOutcome, &d.LastReason)
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "Automation not found")
		return d, false
	}
	return d, !fail(w, err)
}

func (s *Server) readAutomation(w http.ResponseWriter, r *http.Request, a actor) {
	if d, ok := s.automation(w, r, a); ok {
		respond(w, 200, d)
	}
}

func (s *Server) saveAutomation(w http.ResponseWriter, r *http.Request, a actor) {
	var d automationDraft
	if !decode(w, r, &d) {
		return
	}
	d.Name = strings.TrimSpace(d.Name)
	if d.Name == "" || len(d.Name) > 150 || len(d.Graph.Nodes) > 100 || len(d.Graph.Edges) > 1100 || len(d.Graph.Variables) > 100 {
		problem(w, 400, "Enter a name of up to 150 bytes and keep the flow within its size limits")
		return
	}
	graph, err := json.Marshal(d.Graph)
	if fail(w, err) {
		return
	}
	ctx := r.Context()
	if r.Method == "POST" {
		err = s.Pool.QueryRow(ctx, `INSERT INTO automations(workspace_id,name,graph) VALUES($1,$2,$3) RETURNING id,revision,status`, a.Workspace, d.Name, graph).
			Scan(&d.ID, &d.Revision, &d.Status)
		if !fail(w, err) {
			respond(w, 201, d)
		}
		return
	}
	id := r.PathValue("automation")
	if !uuid(id) {
		problem(w, 404, "Automation not found")
		return
	}
	d.ID = id
	err = s.Pool.QueryRow(ctx, `UPDATE automations SET name=$3,graph=$4,revision=revision+1 WHERE workspace_id=$1 AND id=$2 AND revision=$5 RETURNING revision,status`,
		a.Workspace, id, d.Name, graph, d.Revision).Scan(&d.Revision, &d.Status)
	if errors.Is(err, pgx.ErrNoRows) {
		if _, ok := s.automation(w, r, a); ok {
			problem(w, 409, "This draft changed in another editor. Reopen it to load the latest revision.")
		}
		return
	}
	if !fail(w, err) {
		respond(w, 200, d)
	}
}

func (s *Server) simulateAutomation(w http.ResponseWriter, r *http.Request, a actor) {
	var input struct {
		Revision int               `json:"revision"`
		Text     string            `json:"text"`
		Time     *time.Time        `json:"time"`
		Opened   bool              `json:"opened"`
		Replies  []automationReply `json:"replies"`
	}
	if !decode(w, r, &input) {
		return
	}
	if len(input.Replies) > 50 {
		problem(w, 400, "Use at most 50 replies per simulation")
		return
	}
	d, ok := s.automation(w, r, a)
	if !ok {
		return
	}
	if input.Revision != d.Revision {
		problem(w, 409, "Save the current revision before testing")
		return
	}
	issues := d.Graph.validate()
	ctx := r.Context()
	if len(issues) == 0 {
		for _, n := range d.Graph.Nodes {
			if n.Kind != "handoff" {
				continue
			}
			var exists bool
			err := s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM teams WHERE workspace_id=$1 AND id=$2)`, a.Workspace, n.Team).Scan(&exists)
			if fail(w, err) {
				return
			}
			if !exists {
				issues = append(issues, automationError{n.ID, "Choose an available team in this workspace"})
			}
		}
	}
	if len(issues) != 0 {
		respond(w, 200, map[string]any{"errors": issues})
		return
	}
	tx, err := s.Pool.BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if fail(w, err) {
		return
	}
	defer tx.Rollback(ctx)
	policy, err := loadRoutingPolicy(ctx, tx, routingChat{workspace: a.Workspace})
	if fail(w, err) {
		return
	}
	now := time.Now()
	if input.Time != nil {
		now = *input.Time
	}
	trace := d.Graph.simulate(input.Text, input.Opened, policy.withinHours(now, policy.timezone), input.Replies)
	respond(w, 200, map[string]any{"trace": trace})
}

func (s *Server) publishAutomation(w http.ResponseWriter, r *http.Request, a actor) {
	var input struct {
		Revision int `json:"revision"`
	}
	if !decode(w, r, &input) {
		return
	}
	ctx := r.Context()
	tx, err := s.Pool.Begin(ctx)
	if fail(w, err) {
		return
	}
	defer tx.Rollback(ctx)
	if fail(w, lockWorkspace(ctx, tx, a.Workspace)) {
		return
	}
	d, ok := s.automation(w, r, a)
	if !ok {
		return
	}
	if d.Revision != input.Revision {
		problem(w, 409, "Save the latest draft before publishing")
		return
	}
	issues := d.Graph.validate()
	if len(issues) == 0 {
		for _, n := range d.Graph.Nodes {
			if n.Kind != "handoff" {
				continue
			}
			var exists bool
			err = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM teams WHERE workspace_id=$1 AND id=$2)`, a.Workspace, n.Team).Scan(&exists)
			if fail(w, err) {
				return
			}
			if !exists {
				issues = append(issues, automationError{n.ID, "Choose an available team in this workspace"})
			}
		}
	}
	if len(issues) > 0 {
		respond(w, 200, map[string]any{"errors": issues})
		return
	}
	var verifiedPhone string
	err = tx.QueryRow(ctx, `SELECT coalesce((
        SELECT c.phone_id FROM connections c JOIN LATERAL (
          SELECT conversation_id,position FROM messages
          WHERE workspace_id=c.workspace_id AND connection_mode='live' AND connection_phone_id=c.phone_id
            AND direction='inbound' AND state='received' ORDER BY position LIMIT 1
        ) first ON true JOIN messages reply ON reply.workspace_id=c.workspace_id
        WHERE c.workspace_id=$1 AND c.mode='live' AND c.status='connected'
          AND reply.position>first.position AND reply.conversation_id=first.conversation_id
          AND reply.report_sender_id IS NOT NULL AND reply.direction='outbound'
          AND reply.connection_mode=c.mode AND reply.connection_phone_id=c.phone_id
          AND reply.state IN ('delivered','read') LIMIT 1),'')`, a.Workspace).Scan(&verifiedPhone)
	if fail(w, err) {
		return
	}
	if verifiedPhone == "" || s.Local {
		problem(w, 409, "Complete the live WhatsApp onboarding journey before publishing")
		return
	}
	var version string
	err = tx.QueryRow(ctx, `INSERT INTO automation_versions(workspace_id,automation_id,graph,phone_id)
        VALUES($1,$2,$3,$4) RETURNING id`, a.Workspace, d.ID, d.Graph, verifiedPhone).Scan(&version)
	if fail(w, err) {
		return
	}
	keyword := ""
	if d.Graph.Trigger == "keyword" {
		keyword = normalizeAutomationKeyword(d.Graph.Keyword)
	}
	tag, err := tx.Exec(ctx, `UPDATE automations SET status='live',live_version=$3,live_trigger=$4,live_keyword=$5
        WHERE workspace_id=$1 AND id=$2 AND revision=$6`, a.Workspace, d.ID, version, d.Graph.Trigger, keyword, d.Revision)
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.ConstraintName == "automations_live_trigger" {
		problem(w, 409, "A live automation already uses this trigger")
		return
	}
	if fail(w, err) {
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 409, "Draft changed while publishing")
		return
	}
	if fail(w, tx.Commit(ctx)) {
		return
	}
	respond(w, 200, map[string]string{"status": "live"})
}

func (s *Server) pauseAutomation(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("automation")
	if !uuid(id) {
		problem(w, 404, "Automation not found")
		return
	}
	ctx := r.Context()
	tx, err := s.Pool.Begin(ctx)
	if fail(w, err) {
		return
	}
	defer tx.Rollback(ctx)
	if fail(w, lockWorkspace(ctx, tx, a.Workspace)) {
		return
	}
	tag, err := tx.Exec(ctx, `UPDATE automations SET status='paused' WHERE workspace_id=$1 AND id=$2 AND live_version IS NOT NULL`, a.Workspace, id)
	if fail(w, err) {
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 404, "Published automation not found")
		return
	}
	rows, err := tx.Query(ctx, `SELECT c.id FROM conversations c WHERE c.workspace_id=$1 AND
        (EXISTS (SELECT 1 FROM automation_sessions a WHERE a.workspace_id=$1 AND a.conversation_id=c.id AND a.automation_id=$2)
          OR EXISTS (SELECT 1 FROM messages m WHERE m.workspace_id=$1 AND m.conversation_id=c.id AND m.automation_id=$2 AND m.state IN ('queued','retrying')))
        ORDER BY c.id FOR UPDATE`, a.Workspace, id)
	if fail(w, err) {
		return
	}
	chats, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if fail(w, err) {
		return
	}
	for _, chat := range chats {
		if fail(w, stopAutomation(ctx, tx, a.Workspace, chat, id, "Automation paused")) {
			return
		}
	}
	if fail(w, s.audit(ctx, tx, a.Workspace, "", a.ID, "automation paused")) || fail(w, tx.Commit(ctx)) {
		return
	}
	respond(w, 200, map[string]string{"status": "paused"})
}
