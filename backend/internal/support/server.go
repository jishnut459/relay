// Package support implements the local support product. All workspace routes authenticate
// and resolve membership before a tenant ID reaches a query.
package support

import (
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/riverqueue/river"
)

type Server struct {
	HTTPClient                                         *http.Client
	Pool                                               *pgxpool.Pool
	Auth                                               *identity.HTTPHandler
	Local                                              bool
	Origin, SMTP, AppSecret, VerifyToken, GraphVersion string
	MetaAppID, MetaSignupConfigID                      string
	Key                                                []byte
	Jobs                                               *river.Client[pgx.Tx]
	Mailer                                             *identity.Mailer
	Proofreader                                        *Proofreader
}
type actor struct {
	identity.User
	Workspace, Role string
}
type endpoint func(http.ResponseWriter, *http.Request, actor)

var problem = identity.Problem
var respond = identity.JSON
var decode = identity.Decode

func (s *Server) route(m *http.ServeMux, pattern string, admin bool, f endpoint) {
	m.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
		u, e := s.Auth.Current(r)
		if e != nil {
			problem(w, 401, "Sign in required")
			return
		}
		a := actor{User: u, Workspace: r.PathValue("workspace")}
		if a.Workspace != "" {
			if !uuid(a.Workspace) {
				problem(w, 404, "Workspace not found")
				return
			}
			e = s.Pool.QueryRow(r.Context(), `SELECT role FROM workspace_members WHERE workspace_id=$1 AND user_id=$2`, a.Workspace, u.ID).Scan(&a.Role)
			if e != nil {
				problem(w, 403, "Workspace membership required")
				return
			}
			if admin && a.Role == "agent" {
				problem(w, 403, "Owner or admin required")
				return
			}
		}
		if r.PathValue("conversation") != "" && !s.authorizeConversation(w, r, a) {
			return
		}
		f(w, r, a)
	})
}
func uuid(v string) bool {
	if len(v) != 36 {
		return false
	}
	for i, c := range v {
		if i == 8 || i == 13 || i == 18 || i == 23 {
			if c != '-' {
				return false
			}
		} else if !strings.ContainsRune("0123456789abcdefABCDEF", c) {
			return false
		}
	}
	return true
}
func (s *Server) Register(m *http.ServeMux) {
	m.HandleFunc("POST /api/v1/invitations/preview", s.previewInvite)
	s.route(m, "GET /api/v1/workspaces/{workspace}/invitations", true, s.invitations)
	s.route(m, "POST /api/v1/workspaces/{workspace}/invitations/{invitation}/resend", true, s.resendInvite)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/invitations/{invitation}", true, s.revokeInvite)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/members/{member}", true, s.editMember)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/members/{member}", true, s.editMember)
	s.route(m, "GET /api/v1/workspaces/{workspace}/teams", false, s.teams)
	s.route(m, "POST /api/v1/workspaces/{workspace}/teams", true, s.saveTeam)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/teams/{team}", true, s.saveTeam)
	s.route(m, "GET /api/v1/workspaces/{workspace}/teams/{team}/routing", true, s.teamRouting)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/teams/{team}/routing", true, s.teamRouting)
	s.route(m, "GET /api/v1/workspaces", false, s.workspaces)
	s.route(m, "POST /api/v1/workspaces", false, s.createWorkspace)
	s.route(m, "POST /api/v1/invitations/accept", false, s.acceptInvite)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}", true, s.profile)
	s.route(m, "GET /api/v1/workspaces/{workspace}/members", false, s.members)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/availability", false, s.availability)
	s.route(m, "POST /api/v1/workspaces/{workspace}/invitations", true, s.invite)
	s.route(m, "GET /api/v1/workspaces/{workspace}/onboarding", true, s.onboarding)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/onboarding", true, s.saveOnboarding)
	s.route(m, "GET /api/v1/workspaces/{workspace}/connection", false, s.connection)
	s.route(m, "GET /api/v1/workspaces/{workspace}/connection/setup", true, s.setup)
	s.route(m, "GET /api/v1/workspaces/{workspace}/connection/signup", true, s.signupStatus)
	s.route(m, "POST /api/v1/workspaces/{workspace}/connection/signup", true, s.startSignup)
	s.route(m, "POST /api/v1/workspaces/{workspace}/connection/signup/{attempt}/return", true, s.signupReturn)
	s.route(m, "POST /api/v1/workspaces/{workspace}/connection/signup/{attempt}/complete", true, s.completeSignup)
	s.route(m, "GET /api/v1/workspaces/{workspace}/templates", false, s.templates)
	s.route(m, "GET /api/v1/workspaces/{workspace}/template-library", true, s.templateLibrary)
	s.route(m, "POST /api/v1/workspaces/{workspace}/template-drafts", true, s.saveTemplateDraft)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/template-drafts/{draft}", true, s.saveTemplateDraft)
	s.route(m, "POST /api/v1/workspaces/{workspace}/template-drafts/{draft}/submit", true, s.submitTemplateDraft)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/template-library/{entry}", true, s.deleteTemplate)
	s.route(m, "GET /api/v1/workspaces/{workspace}/quick-replies", false, s.quickReplies)
	s.route(m, "POST /api/v1/workspaces/{workspace}/quick-replies", true, s.saveQuickReply)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/quick-replies/{reply}", true, s.saveQuickReply)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/quick-replies/{reply}", true, s.deleteQuickReply)
	s.route(m, "POST /api/v1/workspaces/{workspace}/quick-replies/{reply}/use", false, s.useQuickReply)
	s.route(m, "GET /api/v1/workspaces/{workspace}/proofread", false, s.proofreadStatus)
	s.route(m, "POST /api/v1/workspaces/{workspace}/proofread", false, s.proofread)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/connection", true, s.connect)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/connection", true, s.disconnect)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/payment-alert", true, s.clearPaymentAlert)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations", false, s.conversations)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/counts", false, s.conversationCounts)
	s.route(m, "GET /api/v1/workspaces/{workspace}/reports/agent-performance", true, s.agentPerformance)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/activity", false, s.sampleAgentActivity)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}", false, s.conversation)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/conversations/{conversation}", false, s.updateConversation)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}/messages", false, s.messages)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages", false, s.send)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages/{message}/media/retry", false, s.retryInboundMedia)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages/{message}/resolve", false, s.resolveSend)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}/audit", false, s.history)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}/insights", false, s.contactInsights)
	s.route(m, "POST /api/v1/workspaces/{workspace}/media", false, s.upload)
	s.route(m, "GET /api/v1/workspaces/{workspace}/media/{media}", false, s.media)
	s.route(m, "GET /api/v1/workspaces/{workspace}/events", false, s.events)
	if s.Local {
		s.route(m, "POST /api/v1/workspaces/{workspace}/fake/inbound", true, s.fakeInbound)
	}
	m.HandleFunc("GET /webhooks/meta", s.challenge)
	m.HandleFunc("POST /webhooks/meta", s.webhook)
}
func fail(w http.ResponseWriter, err error) bool {
	if err != nil {
		slog.Error("support operation failed", "error", err)
		problem(w, 503, "Operation unavailable; please retry")
		return true
	}
	return false
}
func (s *Server) workspaces(w http.ResponseWriter, r *http.Request, a actor) {
	rows, e := s.Pool.Query(r.Context(), `SELECT w.id,w.number,w.name,w.profile,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at`, a.ID)
	if fail(w, e) {
		return
	}
	defer rows.Close()
	out := []any{}
	for rows.Next() {
		var id, name, role string
		var number int
		var p json.RawMessage
		if fail(w, rows.Scan(&id, &number, &name, &p, &role)) {
			return
		}
		out = append(out, map[string]any{"id": id, "number": number, "name": name, "profile": p, "role": role})
	}
	if fail(w, rows.Err()) {
		return
	}
	respond(w, 200, out)
}
func (s *Server) createWorkspace(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Name string `json:"name"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Name = strings.TrimSpace(in.Name)
	if len(in.Name) < 1 || len(in.Name) > 120 {
		problem(w, 400, "Workspace name must be 1–120 bytes")
		return
	}
	tx, e := s.Pool.Begin(r.Context())
	if fail(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	var id string
	if fail(w, tx.QueryRow(r.Context(), `INSERT INTO workspaces(name) VALUES($1) RETURNING id`, in.Name).Scan(&id)) {
		return
	}
	if _, e = tx.Exec(r.Context(), `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,'owner')`, id, a.ID, a.Email); fail(w, e) {
		return
	}
	if fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 201, map[string]string{"id": id})
}
func (s *Server) profile(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Business string `json:"business"`
		Timezone string `json:"timezone"`
		TeamDone bool   `json:"team_done"`
	}
	if !decode(w, r, &in) {
		return
	}
	if len(in.Business) > 300 {
		problem(w, 400, "Business profile too long")
		return
	}
	if _, e := time.LoadLocation(in.Timezone); e != nil {
		problem(w, 400, "Invalid timezone")
		return
	}
	b, _ := json.Marshal(in)
	_, e := s.Pool.Exec(r.Context(), `UPDATE workspaces SET profile=profile || $1::jsonb WHERE id=$2`, b, a.Workspace)
	if !fail(w, e) {
		w.WriteHeader(204)
	}
}
func (s *Server) members(w http.ResponseWriter, r *http.Request, a actor) {
	s.list(w, r, `SELECT jsonb_build_object('id',m.user_id,'email',m.email,'name',m.name,'role',m.role,'available',member_available(m.workspace_id,m.user_id,now()),'offline',coalesce(m.offline_until>now(),false),'offline_until',CASE WHEN m.offline_until>now() AND isfinite(m.offline_until) THEN m.offline_until END,'work_hours',m.work_hours,'team_ids',coalesce((SELECT jsonb_agg(team_id ORDER BY team_id) FROM team_members WHERE workspace_id=m.workspace_id AND user_id=m.user_id),'[]')) FROM workspace_members m WHERE m.workspace_id=$1 AND m.user_id IS NOT NULL ORDER BY lower(coalesce(nullif(m.name,''),m.email))`, a.Workspace)
}

type credential struct {
	Token string `json:"token"`
}

func (s *Server) seal(v []byte) ([]byte, error) {
	b, e := aes.NewCipher(s.Key)
	if e != nil {
		return nil, e
	}
	g, e := cipher.NewGCM(b)
	if e != nil {
		return nil, e
	}
	n := make([]byte, g.NonceSize())
	if _, e = rand.Read(n); e != nil {
		return nil, e
	}
	return g.Seal(n, n, v, nil), nil
}
func (s *Server) unseal(v []byte) ([]byte, error) {
	b, e := aes.NewCipher(s.Key)
	if e != nil {
		return nil, e
	}
	g, e := cipher.NewGCM(b)
	if e != nil || len(v) < g.NonceSize() {
		return nil, errors.New("invalid credentials")
	}
	return g.Open(nil, v[:g.NonceSize()], v[g.NonceSize():], nil)
}
func Key(value string, local bool) ([]byte, error) {
	if value == "" && local {
		return []byte("local-demo-key-change-beforelive"), nil
	}
	b, e := base64.StdEncoding.DecodeString(value)
	if e != nil || len(b) != 32 {
		return nil, fmt.Errorf("CREDENTIAL_KEY must be base64 encoded 32 bytes")
	}
	return b, nil
}
func (s *Server) audit(ctx context.Context, tx pgx.Tx, workspace, conversation, user, action string) error {
	var c, u any
	if conversation != "" {
		c = conversation
	}
	if user != "" {
		u = user
	}
	_, e := tx.Exec(ctx, `INSERT INTO audit(workspace_id,conversation_id,user_id,action) VALUES($1,$2,$3,$4)`, workspace, c, u, action)
	return e
}
