package support

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/mail"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

type accessInput struct {
	Name    string   `json:"name"`
	Email   string   `json:"email"`
	Role    string   `json:"role"`
	TeamIDs []string `json:"team_ids"`
	// Absent keeps the current hours, null means always available.
	WorkHours json.RawMessage `json:"work_hours"`
	// Ignored: every agent now sees assigned chats only. Older clients still send it.
	AssignedOnly bool `json:"assigned_only"`
}

func (in *accessInput) validate() string {
	in.Name = strings.TrimSpace(in.Name)
	in.Email = identity.NormalizeEmail(in.Email)
	addr, err := mail.ParseAddress(in.Email)
	if err != nil || addr.Address != in.Email || len(in.Email) > 254 {
		return "Valid teammate email required"
	}
	if in.Name == "" {
		in.Name = strings.Split(in.Email, "@")[0]
	}
	if len(in.Name) > 120 || strings.ContainsAny(in.Name, "\r\n\x00") {
		return "Name must be 1–120 bytes on one line"
	}
	if in.Role != "admin" && in.Role != "agent" {
		return "Choose an administrator or agent role"
	}
	if in.Role == "agent" && in.WorkHours != nil {
		var hours []routingWindow
		if json.Unmarshal(in.WorkHours, &hours) != nil {
			return "Choose valid working hours"
		}
		if msg := validHours(hours); msg != "" {
			return msg
		}
	}
	if len(in.TeamIDs) > 30 {
		return "Choose at most 30 teams"
	}
	seen := map[string]bool{}
	for _, id := range in.TeamIDs {
		if !uuid(id) || seen[id] {
			return "Choose valid, distinct teams"
		}
		seen[id] = true
	}
	return ""
}

// hours is what to store for this person: SQL NULL means always available.
// Only agents have hours. current is used when the request does not send them.
func (in *accessInput) hours(current []byte) []byte {
	switch {
	case in.Role != "agent":
		return nil
	case in.WorkHours == nil:
		return current
	}
	var hours []routingWindow
	if json.Unmarshal(in.WorkHours, &hours) != nil || hours == nil {
		return nil
	}
	raw, _ := json.Marshal(hours)
	return raw
}

const maxAgents = 10

const agentLimitReached = "This workspace can have at most 10 agents"

// agentPlaces counts agents plus invitations that can still be accepted.
// Call it under the workspace lock.
func agentPlaces(ctx context.Context, tx pgx.Tx, workspace string) (int, error) {
	var used int
	err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM workspace_members WHERE workspace_id=$1 AND role='agent')
		+(SELECT count(*) FROM invitations WHERE workspace_id=$1 AND role='agent' AND expires_at>now())`, workspace).Scan(&used)
	return used, err
}

// The workspace lock serializes user/invitation edits and keeps role changes,
// invitation acceptance, and duplicate checks in one workspace consistent.
func (s *Server) userTransaction(w http.ResponseWriter, r *http.Request, a actor) (pgx.Tx, bool) {
	tx, err := s.Pool.Begin(r.Context())
	if fail(w, err) {
		return nil, false
	}
	if err = lockWorkspace(r.Context(), tx, a.Workspace); fail(w, err) {
		tx.Rollback(r.Context())
		return nil, false
	}
	var role string
	err = tx.QueryRow(r.Context(), `SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2`, a.Workspace, a.ID).Scan(&role)
	if err != nil || role == "agent" {
		tx.Rollback(r.Context())
		problem(w, 403, "Owner or admin required")
		return nil, false
	}
	return tx, true
}

func resolveTeams(ctx context.Context, tx pgx.Tx, workspace string, ids []string) ([]string, error) {
	if len(ids) == 0 {
		var id string
		err := tx.QueryRow(ctx, `SELECT id FROM teams WHERE workspace_id=$1 AND is_default`, workspace).Scan(&id)
		return []string{id}, err
	}
	var count int
	err := tx.QueryRow(ctx, `SELECT count(*) FROM teams WHERE workspace_id=$1 AND id=ANY($2::uuid[])`, workspace, ids).Scan(&count)
	if err != nil {
		return nil, err
	}
	if count != len(ids) {
		return nil, fmt.Errorf("Teams must belong to this workspace")
	}
	return ids, nil
}

func (s *Server) invite(w http.ResponseWriter, r *http.Request, a actor) {
	var in accessInput
	if !decode(w, r, &in) {
		return
	}
	if msg := in.validate(); msg != "" {
		problem(w, 400, msg)
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	var exists bool
	err := tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND email=$2) OR EXISTS(SELECT 1 FROM invitations WHERE workspace_id=$1 AND email=$2)`, a.Workspace, in.Email).Scan(&exists)
	if fail(w, err) {
		return
	}
	if exists {
		problem(w, 409, "This teammate is already a member or has an invitation; edit or resend it instead")
		return
	}
	if in.Role == "agent" {
		used, err := agentPlaces(r.Context(), tx, a.Workspace)
		if fail(w, err) {
			return
		}
		if used >= maxAgents {
			problem(w, 409, agentLimitReached)
			return
		}
	}
	teams, err := resolveTeams(r.Context(), tx, a.Workspace, in.TeamIDs)
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	token, hash, err := identity.NewSessionToken()
	if fail(w, err) {
		return
	}
	var id string
	err = tx.QueryRow(r.Context(), `INSERT INTO invitations(token_hash,workspace_id,email,role,expires_at,name,work_hours,created_by) VALUES($1,$2,$3,$4,now()+interval '48 hours',$5,$6,$7) RETURNING id`, hash[:], a.Workspace, in.Email, in.Role, in.Name, in.hours(defaultWorkHours()), a.ID).Scan(&id)
	if fail(w, err) {
		return
	}
	for _, team := range teams {
		_, err = tx.Exec(r.Context(), `INSERT INTO invitation_teams(workspace_id,invitation_id,team_id) VALUES($1,$2,$3)`, a.Workspace, id, team)
		if fail(w, err) {
			return
		}
	}
	if fail(w, s.invitationEmail(r.Context(), tx, a.Workspace, in.Email, in.Name, token)) {
		return
	}
	if fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "invitation created "+in.Email)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 201, map[string]string{"id": id})
}

func defaultWorkHours() []byte {
	raw, _ := json.Marshal(defaultHours())
	return raw
}

func (s *Server) invitationEmail(ctx context.Context, tx pgx.Tx, workspace, email, name, token string) error {
	var business string
	if err := tx.QueryRow(ctx, `SELECT name FROM workspaces WHERE id=$1`, workspace).Scan(&business); err != nil {
		return err
	}
	message, err := identity.InvitationEmail(s.Origin, token, name, business, email)
	if err != nil {
		return err
	}
	return identity.SendEmail(ctx, s.Mailer, s.Local, s.SMTP, email, message)
}

func (s *Server) invitations(w http.ResponseWriter, r *http.Request, a actor) {
	s.list(w, r, `SELECT jsonb_build_object('id',i.id,'name',i.name,'email',i.email,'role',i.role,'work_hours',i.work_hours,'expires_at',i.expires_at,'status',CASE WHEN i.expires_at>now() THEN 'pending' ELSE 'expired' END,'team_ids',coalesce((SELECT jsonb_agg(team_id ORDER BY team_id) FROM invitation_teams WHERE invitation_id=i.id),'[]')) FROM invitations i WHERE i.workspace_id=$1 ORDER BY i.created_at DESC,i.id`, a.Workspace)
}

func (s *Server) resendInvite(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("invitation")
	if !uuid(id) {
		problem(w, 404, "Invitation not found")
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	var email, name, role string
	var expired bool
	err := tx.QueryRow(r.Context(), `SELECT email,name,role,expires_at<=now() FROM invitations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, a.Workspace, id).Scan(&email, &name, &role, &expired)
	if err == pgx.ErrNoRows {
		problem(w, 404, "Invitation not found")
		return
	}
	if fail(w, err) {
		return
	}
	var member bool
	if fail(w, tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND email=$2)`, a.Workspace, email).Scan(&member)) {
		return
	}
	if member {
		problem(w, 409, "This teammate is already a member")
		return
	}
	// Reviving an expired invitation takes a place again.
	if role == "agent" && expired {
		used, err := agentPlaces(r.Context(), tx, a.Workspace)
		if fail(w, err) {
			return
		}
		if used >= maxAgents {
			problem(w, 409, agentLimitReached)
			return
		}
	}
	token, hash, err := identity.NewSessionToken()
	if fail(w, err) {
		return
	}
	_, err = tx.Exec(r.Context(), `UPDATE invitations SET token_hash=$3,expires_at=now()+interval '48 hours' WHERE workspace_id=$1 AND id=$2`, a.Workspace, id, hash[:])
	if fail(w, err) {
		return
	}
	// Failed delivery rolls back the rotation so the previous invitation still works.
	if fail(w, s.invitationEmail(r.Context(), tx, a.Workspace, email, name, token)) || fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "invitation resent "+email)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(204)
}

func (s *Server) revokeInvite(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("invitation")
	if !uuid(id) {
		problem(w, 404, "Invitation not found")
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	var email string
	err := tx.QueryRow(r.Context(), `DELETE FROM invitations WHERE workspace_id=$1 AND id=$2 RETURNING email`, a.Workspace, id).Scan(&email)
	if err == pgx.ErrNoRows {
		problem(w, 404, "Invitation not found")
		return
	}
	if fail(w, err) || fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "invitation revoked "+email)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(204)
}

func (s *Server) previewInvite(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &in) {
		return
	}
	if len(in.Token) != 43 {
		problem(w, 400, "Invitation expired, used or revoked")
		return
	}
	hash := identity.HashSessionToken(in.Token)
	var out json.RawMessage
	err := s.Pool.QueryRow(r.Context(), `SELECT jsonb_build_object('name',i.name,'email',i.email,'role',i.role,'workspace',w.name,'expires_at',i.expires_at) FROM invitations i JOIN workspaces w ON w.id=i.workspace_id WHERE i.token_hash=$1 AND i.expires_at>now()`, hash[:]).Scan(&out)
	if err == pgx.ErrNoRows {
		problem(w, 400, "Invitation expired, used or revoked")
		return
	}
	if !fail(w, err) {
		respond(w, 200, out)
	}
}

func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &in) {
		return
	}
	hash := identity.HashSessionToken(in.Token)
	tx, err := s.Pool.Begin(r.Context())
	if fail(w, err) {
		return
	}
	defer tx.Rollback(r.Context())
	var workspace string
	err = tx.QueryRow(r.Context(), `SELECT workspace_id FROM invitations WHERE token_hash=$1 AND email=$2 AND expires_at>now()`, hash[:], a.Email).Scan(&workspace)
	if err == pgx.ErrNoRows {
		problem(w, 400, "Invitation expired, used, or belongs to another email")
		return
	}
	if fail(w, err) {
		return
	}
	if err = lockWorkspace(r.Context(), tx, workspace); fail(w, err) {
		return
	}
	var id, name, role string
	var hours []byte
	err = tx.QueryRow(r.Context(), `SELECT id,name,role,work_hours FROM invitations WHERE token_hash=$1 AND email=$2 AND expires_at>now() FOR UPDATE`, hash[:], a.Email).Scan(&id, &name, &role, &hours)
	if err == pgx.ErrNoRows {
		problem(w, 400, "Invitation expired, used, or belongs to another email")
		return
	}
	if fail(w, err) {
		return
	}
	var exists bool
	if fail(w, tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2)`, workspace, a.ID).Scan(&exists)) {
		return
	}
	if exists {
		problem(w, 409, "You are already a member of this workspace")
		return
	}
	if role == "agent" {
		var agents int
		if fail(w, tx.QueryRow(r.Context(), `SELECT count(*) FROM workspace_members WHERE workspace_id=$1 AND role='agent'`, workspace).Scan(&agents)) {
			return
		}
		if agents >= maxAgents {
			problem(w, 409, agentLimitReached)
			return
		}
	}
	_, err = tx.Exec(r.Context(), `INSERT INTO workspace_members(workspace_id,user_id,email,role,name,work_hours) VALUES($1,$2,$3,$4,$5,$6)`, workspace, a.ID, a.Email, role, name, hours)
	if fail(w, err) {
		return
	}
	var teams []string
	rows, err := tx.Query(r.Context(), `SELECT team_id::text FROM invitation_teams WHERE invitation_id=$1`, id)
	if fail(w, err) {
		return
	}
	for rows.Next() {
		var team string
		if err = rows.Scan(&team); err != nil {
			break
		}
		teams = append(teams, team)
	}
	rows.Close()
	if fail(w, err) || fail(w, rows.Err()) {
		return
	}
	if len(teams) > 0 {
		if _, err = tx.Exec(r.Context(), `DELETE FROM team_members WHERE workspace_id=$1 AND user_id=$2`, workspace, a.ID); fail(w, err) {
			return
		}
		for _, team := range teams {
			if _, err = tx.Exec(r.Context(), `INSERT INTO team_members VALUES($1,$2,$3)`, workspace, team, a.ID); fail(w, err) {
				return
			}
		}
	}
	if _, err = tx.Exec(r.Context(), `DELETE FROM invitations WHERE id=$1`, id); fail(w, err) {
		return
	}
	if fail(w, s.audit(r.Context(), tx, workspace, "", a.ID, "invitation accepted "+a.Email)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 200, map[string]string{"id": workspace})
}

func (s *Server) teams(w http.ResponseWriter, r *http.Request, a actor) {
	s.list(w, r, `SELECT jsonb_build_object('id',t.id,'name',t.name,'is_default',t.is_default,'user_ids',coalesce((SELECT jsonb_agg(user_id ORDER BY user_id) FROM team_members WHERE workspace_id=t.workspace_id AND team_id=t.id),'[]')) FROM teams t WHERE t.workspace_id=$1 ORDER BY t.is_default DESC,lower(t.name)`, a.Workspace)
}

func (s *Server) saveTeam(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" || len(in.Name) > 120 || strings.ContainsAny(in.Name, "\r\n\x00") {
		problem(w, 400, "Team name must be 1–120 bytes on one line")
		return
	}
	id := r.PathValue("team")
	if id != "" && !uuid(id) {
		problem(w, 404, "Team not found")
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	status := 200
	var err error
	if id == "" {
		status = 201
		err = tx.QueryRow(r.Context(), `INSERT INTO teams(workspace_id,name) VALUES($1,$2) RETURNING id`, a.Workspace, in.Name).Scan(&id)
	} else {
		err = tx.QueryRow(r.Context(), `UPDATE teams SET name=$3 WHERE workspace_id=$1 AND id=$2 RETURNING id`, a.Workspace, id, in.Name).Scan(&id)
	}
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "23505" {
		problem(w, 409, "A team with this name already exists")
		return
	}
	if err == pgx.ErrNoRows {
		problem(w, 404, "Team not found")
		return
	}
	if fail(w, err) || fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "team saved "+in.Name)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, status, map[string]string{"id": id})
}

func (s *Server) editMember(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("member")
	if !uuid(id) {
		problem(w, 404, "Teammate not found")
		return
	}
	tx, ok := s.userTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	var email, role string
	var current []byte
	err := tx.QueryRow(r.Context(), `SELECT email,role,work_hours FROM workspace_members WHERE workspace_id=$1 AND user_id=$2 FOR UPDATE`, a.Workspace, id).Scan(&email, &role, &current)
	if err == pgx.ErrNoRows {
		problem(w, 404, "Teammate not found")
		return
	}
	if fail(w, err) {
		return
	}
	if role == "owner" {
		problem(w, 403, "The workspace owner cannot be edited or removed")
		return
	}
	if _, err = tx.Exec(r.Context(), `SELECT set_config('relay.report_actor',$1,true)`, a.ID); fail(w, err) {
		return
	}
	if r.Method == http.MethodDelete {
		if id == a.ID {
			problem(w, 400, "You cannot remove yourself")
			return
		}
		_, err = tx.Exec(r.Context(), `UPDATE conversations SET assigned_to=NULL WHERE workspace_id=$1 AND assigned_to=$2`, a.Workspace, id)
		if fail(w, err) {
			return
		}
		_, err = tx.Exec(r.Context(), `DELETE FROM workspace_members WHERE workspace_id=$1 AND user_id=$2`, a.Workspace, id)
		if fail(w, err) || fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "member removed "+email)) || fail(w, tx.Commit(r.Context())) {
			return
		}
		w.WriteHeader(204)
		return
	}
	var in accessInput
	if !decode(w, r, &in) {
		return
	}
	in.Email = email
	if msg := in.validate(); msg != "" {
		problem(w, 400, msg)
		return
	}
	teams, err := resolveTeams(r.Context(), tx, a.Workspace, in.TeamIDs)
	if err != nil {
		problem(w, 400, err.Error())
		return
	}
	if in.Role == "agent" && role != "agent" {
		used, err := agentPlaces(r.Context(), tx, a.Workspace)
		if fail(w, err) {
			return
		}
		if used >= maxAgents {
			problem(w, 409, agentLimitReached)
			return
		}
		current = defaultWorkHours()
	}
	_, err = tx.Exec(r.Context(), `UPDATE workspace_members SET name=$3,role=$4,work_hours=$5 WHERE workspace_id=$1 AND user_id=$2`, a.Workspace, id, in.Name, in.Role, in.hours(current))
	if fail(w, err) {
		return
	}
	if _, err = tx.Exec(r.Context(), `DELETE FROM team_members WHERE workspace_id=$1 AND user_id=$2`, a.Workspace, id); fail(w, err) {
		return
	}
	for _, team := range teams {
		if _, err = tx.Exec(r.Context(), `INSERT INTO team_members VALUES($1,$2,$3)`, a.Workspace, team, id); fail(w, err) {
			return
		}
	}
	// Moving a member out of a team must not leave invisible work assigned to them.
	_, err = tx.Exec(r.Context(), `UPDATE conversations SET assigned_to=NULL WHERE workspace_id=$1 AND assigned_to=$2 AND NOT can_access_conversation($1,$2,id)`, a.Workspace, id)
	if fail(w, err) || fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "member updated "+email)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(204)
}

// Used by the list and all conversation endpoints, including attachments and audit.
func (s *Server) authorizeConversation(w http.ResponseWriter, r *http.Request, a actor) bool {
	id := r.PathValue("conversation")
	// Addresses name a chat by its number within the workspace.
	if number, err := strconv.ParseInt(id, 10, 32); err == nil {
		err = s.Pool.QueryRow(r.Context(), `SELECT id FROM conversations WHERE workspace_id=$1 AND number=$2`, a.Workspace, number).Scan(&id)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			fail(w, err)
			return false
		}
		r.SetPathValue("conversation", id)
	}
	if !uuid(id) {
		problem(w, 404, "Conversation not found")
		return false
	}
	var allowed bool
	err := s.Pool.QueryRow(r.Context(), `SELECT can_access_conversation($1,$2,$3)`, a.Workspace, a.ID, id).Scan(&allowed)
	if fail(w, err) {
		return false
	}
	if !allowed {
		problem(w, 404, "Conversation not found")
	}
	return allowed
}
