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
	"net/mail"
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
	Key                                                []byte
	Jobs                                               *river.Client[pgx.Tx]
	Mailer                                             *identity.Mailer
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
	s.route(m, "GET /api/v1/workspaces", false, s.workspaces)
	s.route(m, "POST /api/v1/workspaces", false, s.createWorkspace)
	s.route(m, "POST /api/v1/invitations/accept", false, s.acceptInvite)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}", true, s.profile)
	s.route(m, "GET /api/v1/workspaces/{workspace}/members", false, s.members)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/availability", false, s.availability)
	s.route(m, "POST /api/v1/workspaces/{workspace}/invitations", true, s.invite)
	s.route(m, "GET /api/v1/workspaces/{workspace}/connection", false, s.connection)
	s.route(m, "GET /api/v1/workspaces/{workspace}/connection/setup", true, s.setup)
	s.route(m, "GET /api/v1/workspaces/{workspace}/templates", false, s.templates)
	s.route(m, "GET /api/v1/workspaces/{workspace}/quick-replies", false, s.quickReplies)
	s.route(m, "POST /api/v1/workspaces/{workspace}/quick-replies", true, s.saveQuickReply)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/quick-replies/{reply}", true, s.saveQuickReply)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/quick-replies/{reply}", true, s.deleteQuickReply)
	s.route(m, "POST /api/v1/workspaces/{workspace}/quick-replies/{reply}/use", false, s.useQuickReply)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/connection", true, s.connect)
	s.route(m, "DELETE /api/v1/workspaces/{workspace}/connection", true, s.disconnect)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations", false, s.conversations)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}", false, s.conversation)
	s.route(m, "PATCH /api/v1/workspaces/{workspace}/conversations/{conversation}", false, s.updateConversation)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}/messages", false, s.messages)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages", false, s.send)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages/{message}/media/retry", false, s.retryInboundMedia)
	s.route(m, "POST /api/v1/workspaces/{workspace}/conversations/{conversation}/messages/{message}/resolve", false, s.resolveSend)
	s.route(m, "GET /api/v1/workspaces/{workspace}/conversations/{conversation}/audit", false, s.history)
	s.route(m, "POST /api/v1/workspaces/{workspace}/media", false, s.upload)
	s.route(m, "GET /api/v1/workspaces/{workspace}/media/{media}", false, s.media)
	s.route(m, "GET /api/v1/workspaces/{workspace}/events", false, s.events)
	s.route(m, "GET /api/v1/workspaces/{workspace}/workflow", false, s.workflow)
	s.route(m, "PUT /api/v1/workspaces/{workspace}/workflow", true, s.saveWorkflow)
	s.route(m, "POST /api/v1/workspaces/{workspace}/workflow/publish", true, s.publishWorkflow)
	s.route(m, "POST /api/v1/workspaces/{workspace}/workflow/simulate", false, s.simulate)
	if s.Local {
		s.route(m, "POST /api/v1/workspaces/{workspace}/fake/inbound", false, s.fakeInbound)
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
	rows, e := s.Pool.Query(r.Context(), `SELECT w.id,w.name,w.profile,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=$1 ORDER BY w.created_at`, a.ID)
	if fail(w, e) {
		return
	}
	defer rows.Close()
	out := []any{}
	for rows.Next() {
		var id, name, role string
		var p json.RawMessage
		if fail(w, rows.Scan(&id, &name, &p, &role)) {
			return
		}
		out = append(out, map[string]any{"id": id, "name": name, "profile": p, "role": role})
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
	_, e := s.Pool.Exec(r.Context(), `UPDATE workspaces SET profile=$1 WHERE id=$2`, b, a.Workspace)
	if !fail(w, e) {
		w.WriteHeader(204)
	}
}
func (s *Server) members(w http.ResponseWriter, r *http.Request, a actor) {
	rows, e := s.Pool.Query(r.Context(), `SELECT user_id,email,role,available FROM workspace_members WHERE workspace_id=$1 AND user_id IS NOT NULL ORDER BY email`, a.Workspace)
	if fail(w, e) {
		return
	}
	defer rows.Close()
	out := []any{}
	for rows.Next() {
		var id, email, role string
		var av bool
		if fail(w, rows.Scan(&id, &email, &role, &av)) {
			return
		}
		out = append(out, map[string]any{"id": id, "email": email, "role": role, "available": av})
	}
	if !fail(w, rows.Err()) {
		respond(w, 200, out)
	}
}
func (s *Server) availability(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Available bool `json:"available"`
	}
	if !decode(w, r, &in) {
		return
	}
	_, e := s.Pool.Exec(r.Context(), `UPDATE workspace_members SET available=$1 WHERE workspace_id=$2 AND user_id=$3`, in.Available, a.Workspace, a.ID)
	if !fail(w, e) {
		w.WriteHeader(204)
	}
}
func (s *Server) invite(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Email string `json:"email"`
		Role  string `json:"role"`
	}
	if !decode(w, r, &in) {
		return
	}
	in.Email = identity.NormalizeEmail(in.Email)
	addr, e := mail.ParseAddress(in.Email)
	if e != nil || addr.Address != in.Email || len(in.Email) > 254 || (in.Role != "admin" && in.Role != "agent") {
		problem(w, 400, "Valid email and admin/agent role required")
		return
	}
	token, hash, e := identity.NewSessionToken()
	if fail(w, e) {
		return
	}
	_, e = s.Pool.Exec(r.Context(), `INSERT INTO invitations VALUES($1,$2,$3,$4,now()+interval '48 hours')`, hash[:], a.Workspace, in.Email, in.Role)
	if fail(w, e) {
		return
	}
	var mailErr error
	if s.Mailer != nil {
		mailErr = s.Mailer.Send(r.Context(), in.Email, "Join your support team", s.Origin+"/?invite="+token)
	} else if s.Local {
		mailErr = identity.SendMail(s.SMTP, in.Email, "Join your support team", s.Origin+"/?invite="+token)
	} else {
		mailErr = errors.New("Email delivery is not configured")
	}
	if fail(w, mailErr) {
		return
	}
	w.WriteHeader(201)
}
func (s *Server) acceptInvite(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Token string `json:"token"`
	}
	if !decode(w, r, &in) {
		return
	}
	hash := identity.HashSessionToken(in.Token)
	tx, e := s.Pool.Begin(r.Context())
	if fail(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	var workspace, role string
	e = tx.QueryRow(r.Context(), `DELETE FROM invitations WHERE token_hash=$1 AND email=$2 AND expires_at>now() RETURNING workspace_id,role`, hash[:], a.Email).Scan(&workspace, &role)
	if e != nil {
		problem(w, 400, "Invitation expired, used, or belongs to another email")
		return
	}
	_, e = tx.Exec(r.Context(), `INSERT INTO workspace_members(workspace_id,user_id,email,role) VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id,email) DO NOTHING`, workspace, a.ID, a.Email, role)
	if fail(w, e) || fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 200, map[string]string{"id": workspace})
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
