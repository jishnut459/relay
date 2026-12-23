package support

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
)

type signupAttempt struct {
	ID        string    `json:"id"`
	State     string    `json:"state"`
	Type      string    `json:"signup_type"`
	Version   string    `json:"signup_version,omitempty"`
	ExpiresAt time.Time `json:"expires_at"`
	// Set once Meta confirms the number belongs to the authorized account.
	DisplayPhone string `json:"display_phone,omitempty"`
	waba, phone  string
	accounts     []string
	secret       []byte
	expired      bool
}

type signupProgress struct {
	Enabled      bool           `json:"enabled"`
	AppID        string         `json:"app_id,omitempty"`
	ConfigID     string         `json:"config_id,omitempty"`
	GraphVersion string         `json:"graph_version,omitempty"`
	Attempt      *signupAttempt `json:"attempt,omitempty"`
}

func (s *Server) signupProgress() signupProgress {
	if !s.liveSetup().SignupReady {
		return signupProgress{}
	}
	return signupProgress{Enabled: true, AppID: s.MetaAppID, ConfigID: s.MetaSignupConfigID, GraphVersion: s.GraphVersion}
}

const signupColumns = `id,state,expires_at,waba_id,phone_id,secret,expires_at <= now(),signup_type,messaging_account_ids,display_phone`

func scanSignup(row pgx.Row) (signupAttempt, error) {
	var out signupAttempt
	err := row.Scan(&out.ID, &out.State, &out.ExpiresAt, &out.waba, &out.phone, &out.secret, &out.expired, &out.Type, &out.accounts, &out.DisplayPhone)
	return out, err
}

func (a signupAttempt) public() signupAttempt {
	if a.Type == "v5" || len(a.accounts) != 0 {
		a.Version = "v5"
	}
	if a.expired {
		a.State = "expired"
	} else if a.State == "pending" && a.phone == "" {
		a.State = "waiting"
	}
	return a
}

func (s *Server) signupStatus(w http.ResponseWriter, r *http.Request, a actor) {
	w.Header().Set("Cache-Control", "no-store")
	out := s.signupProgress()
	if out.Enabled {
		attempt, err := scanSignup(s.Pool.QueryRow(r.Context(), `SELECT `+signupColumns+`
			FROM embedded_signup_attempts WHERE workspace_id=$1 AND user_id=$2 AND session_id=$3`, a.Workspace, a.ID, a.SessionID))
		if err == nil {
			view := attempt.public()
			out.Attempt = &view
		} else if !errors.Is(err, pgx.ErrNoRows) && fail(w, err) {
			return
		}
	}
	respond(w, 200, out)
}

func (s *Server) startSignup(w http.ResponseWriter, r *http.Request, a actor) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Type string `json:"signup_type"`
	}
	if r.ContentLength != 0 && !decode(w, r, &in) {
		return
	}
	if in.Type == "" {
		in.Type = "dedicated"
	}
	if in.Type != "dedicated" && in.Type != "coexistence" && in.Type != "v5" {
		problem(w, 400, "Choose a supported WhatsApp signup path.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
	defer cancel()
	conn, release, ok := s.signupConnection(ctx, w, a.Workspace)
	if !ok {
		return
	}
	defer release()
	if !signupAuthorized(ctx, w, conn, a) {
		return
	}
	// An explicit restart replaces only the caller's attempt. Keep a
	// registration with an ambiguous outcome available for reconciliation.
	attempt, err := scanSignup(conn.QueryRow(ctx, `INSERT INTO embedded_signup_attempts(workspace_id,user_id,session_id,signup_type)
		VALUES($1,$2,$3,$4) ON CONFLICT(workspace_id,session_id) DO UPDATE
		SET id=gen_random_uuid(),created_at=now(),expires_at=now()+interval '30 minutes',
		    state='waiting',waba_id='',phone_id='',secret=NULL,signup_type=$4,messaging_account_ids='{}',display_phone=''
		WHERE embedded_signup_attempts.expires_at <= now()
		   OR embedded_signup_attempts.state NOT IN ('registering','retry_registration','registered')
		RETURNING `+signupColumns, a.Workspace, a.ID, a.SessionID, in.Type))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 409, "Check the previous phone registration before starting again.")
		return
	}
	if !fail(w, err) {
		respond(w, 201, attempt.public())
	}
}

const signupWorkspaceLock = "whatsapp-connection:"
const signupPhoneLock = "whatsapp-phone:"

// Keep the session advisory lock across committed state transitions. A crash
// releases the lock but leaves the provider intent available for reconciliation.
func (s *Server) signupConnection(ctx context.Context, w http.ResponseWriter, workspace string) (*pgxpool.Conn, func(), bool) {
	if !s.liveSetup().SignupReady {
		problem(w, 409, "Guided Meta signup is unavailable. Check the live setup configuration.")
		return nil, nil, false
	}
	conn, err := s.Pool.Acquire(ctx)
	if fail(w, err) {
		return nil, nil, false
	}
	lock := signupWorkspaceLock + workspace
	release := func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if _, err := conn.Exec(cleanup, `SELECT pg_advisory_unlock_all()`); err != nil {
			_ = conn.Hijack().Close(cleanup)
			return
		}
		conn.Release()
	}
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended($1,0))`, lock); fail(w, err) {
		release()
		return nil, nil, false
	}
	return conn, release, true
}

func loadSignup(ctx context.Context, w http.ResponseWriter, conn *pgxpool.Conn, a actor, id string) (signupAttempt, bool) {
	if !uuid(id) {
		problem(w, 404, "Signup attempt not found")
		return signupAttempt{}, false
	}
	attempt, err := scanSignup(conn.QueryRow(ctx, `SELECT `+signupColumns+`
		FROM embedded_signup_attempts WHERE id=$1 AND workspace_id=$2 AND user_id=$3 AND session_id=$4`, id, a.Workspace, a.ID, a.SessionID))
	if errors.Is(err, pgx.ErrNoRows) {
		problem(w, 404, "Signup attempt not found")
		return signupAttempt{}, false
	}
	if fail(w, err) {
		return signupAttempt{}, false
	}
	if attempt.expired {
		problem(w, 410, "This Meta signup expired. Start again to get a fresh authorization.")
		return signupAttempt{}, false
	}
	return attempt, true
}

func (s *Server) signupReturn(w http.ResponseWriter, r *http.Request, a actor) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		Code     string   `json:"code"`
		WABA     string   `json:"waba_id"`
		Phone    string   `json:"phone_id"`
		Cancel   bool     `json:"cancel"`
		Accounts []string `json:"messaging_account_ids"`
		OnApp    *bool    `json:"is_on_biz_app"`
	}
	if !decode(w, r, &in) {
		return
	}
	hasAssets := in.WABA != "" || in.Phone != "" || in.Accounts != nil || in.OnApp != nil
	v5Assets := in.Accounts != nil || in.OnApp != nil
	validAccount := digits(in.WABA)
	if v5Assets {
		validAccount = in.WABA == "" && in.OnApp != nil && validSignupAccounts(in.Accounts)
	}
	if (hasAssets && (!validAccount || !digits(in.Phone))) ||
		(in.Code == "" && !hasAssets && !in.Cancel) ||
		(in.Cancel && (in.Code != "" || hasAssets)) || !validSignupCode(in.Code) {
		problem(w, 400, "Invalid Meta signup return")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 22*time.Second)
	defer cancel()
	conn, release, ok := s.signupConnection(ctx, w, a.Workspace)
	if !ok {
		return
	}
	defer release()
	attempt, ok := loadSignup(ctx, w, conn, a, r.PathValue("attempt"))
	if !ok {
		return
	}
	if !signupAuthorized(ctx, w, conn, a) {
		return
	}
	if hasAssets {
		signupType := attempt.Type
		if v5Assets {
			signupType = "dedicated"
			if *in.OnApp {
				signupType = "coexistence"
			}
		}
		if v5Assets != (attempt.Type == "v5" || len(attempt.accounts) != 0) ||
			(attempt.phone != "" && (attempt.phone != in.Phone || attempt.waba != in.WABA ||
				attempt.Type != signupType || !slices.Equal(attempt.accounts, in.Accounts))) {
			problem(w, 409, "The Meta return does not match this signup attempt. Start again.")
			return
		}
		if attempt.phone == "" && attempt.State != "cancelled" && attempt.State != "restart" && attempt.State != "exchanging" {
			if in.Accounts == nil {
				in.Accounts = []string{}
			}
			if _, err := conn.Exec(ctx, `UPDATE embedded_signup_attempts
				SET phone_id=$2,waba_id=$3,signup_type=$4,messaging_account_ids=$5 WHERE id=$1`,
				attempt.ID, in.Phone, in.WABA, signupType, in.Accounts); fail(w, err) {
				return
			}
			attempt.phone, attempt.waba, attempt.Type, attempt.accounts = in.Phone, in.WABA, signupType, in.Accounts
		}
	}
	switch attempt.State {
	case "connected", "needs_pin", "registered", "registering", "retry_registration", "cancelled", "restart":
		respond(w, 200, attempt.public())
		return
	case "exchanging":
		// The lock proves no request is still exchanging this single-use code.
		problem(w, 409, "The code exchange was interrupted. Start a new Meta signup.")
		return
	}
	if in.Cancel {
		if _, err := conn.Exec(ctx, `UPDATE embedded_signup_attempts SET state='cancelled',secret=NULL WHERE id=$1`, attempt.ID); !fail(w, err) {
			attempt.State = "cancelled"
			respond(w, 200, attempt.public())
		}
		return
	}
	if in.Code != "" && attempt.State == "waiting" {
		if !s.exchangeSignup(w, ctx, conn, &attempt, in.Code) {
			return
		}
	}
	respond(w, 200, attempt.public())
}

func validSignupAccounts(accounts []string) bool {
	if len(accounts) == 0 || len(accounts) > 100 {
		return false
	}
	for _, id := range accounts {
		if !digits(id) {
			return false
		}
	}
	return true
}

// Purge pending credentials even if the customer never returns. Retain the
// expired status for a day so the next page load can explain what happened.
type signupPruneArgs struct{}

func (signupPruneArgs) Kind() string { return "support_signup_prune" }

type signupPruneWorker struct {
	river.WorkerDefaults[signupPruneArgs]
	s *Server
}

func (w *signupPruneWorker) Work(ctx context.Context, _ *river.Job[signupPruneArgs]) error {
	return w.s.pruneSignupAttempts(ctx)
}

func (s *Server) pruneSignupAttempts(ctx context.Context) error {
	_, err := s.Pool.Exec(ctx, `UPDATE embedded_signup_attempts SET secret=NULL WHERE expires_at <= now() AND secret IS NOT NULL`)
	if err != nil {
		return err
	}
	_, err = s.Pool.Exec(ctx, `DELETE FROM embedded_signup_attempts WHERE expires_at <= now()-interval '1 day'`)
	return err
}

func (s *Server) connectionTransaction(w http.ResponseWriter, r *http.Request, a actor) (pgx.Tx, bool) {
	ctx := r.Context()
	tx, err := s.Pool.Begin(ctx)
	if fail(w, err) {
		return nil, false
	}
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, signupWorkspaceLock+a.Workspace); fail(w, err) ||
		!signupAuthorized(ctx, w, tx, a) {
		_ = tx.Rollback(context.Background())
		return nil, false
	}
	return tx, true
}

func (s *Server) exchangeSignup(w http.ResponseWriter, ctx context.Context, conn *pgxpool.Conn, attempt *signupAttempt, code string) bool {
	if _, err := conn.Exec(ctx, `UPDATE embedded_signup_attempts SET state='exchanging' WHERE id=$1`, attempt.ID); fail(w, err) {
		return false
	}
	token, err := s.signupToken(ctx, code)
	if err != nil {
		// Never retry a code after an ambiguous result. The provider may have consumed it.
		_, _ = conn.Exec(ctx, `UPDATE embedded_signup_attempts SET state='restart' WHERE id=$1`, attempt.ID)
		problem(w, 422, "Meta could not exchange the authorization. Start again, click Finish, and grant both WhatsApp permissions.")
		return false
	}
	secret, err := s.seal([]byte(token))
	if fail(w, err) {
		return false
	}
	result, err := conn.Exec(ctx, `UPDATE embedded_signup_attempts SET state='pending',secret=$2 WHERE id=$1 AND expires_at>now()`, attempt.ID, secret)
	if fail(w, err) {
		return false
	}
	if result.RowsAffected() == 0 {
		problem(w, 410, "This signup expired before authorization was saved. Start again.")
		return false
	}
	attempt.State = "pending"
	return true
}

func (s *Server) completeSignup(w http.ResponseWriter, r *http.Request, a actor) {
	w.Header().Set("Cache-Control", "no-store")
	var in struct {
		PIN string `json:"pin"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.PIN != "" && !registrationPIN.MatchString(in.PIN) {
		problem(w, 400, "Choose a six-digit two-step verification PIN.")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 55*time.Second)
	defer cancel()
	conn, release, ok := s.signupConnection(ctx, w, a.Workspace)
	if !ok {
		return
	}
	defer release()
	attempt, ok := loadSignup(ctx, w, conn, a, r.PathValue("attempt"))
	if !ok {
		return
	}
	switch attempt.State {
	case "connected":
		respond(w, 200, attempt.public())
		return
	case "pending", "needs_pin", "registering", "retry_registration", "registered":
		if attempt.phone == "" {
			problem(w, 409, "Meta did not return the account and phone. Finish the popup or start again.")
			return
		}
	default:
		problem(w, 409, "This signup is not ready to complete. Finish the Meta popup or start again.")
		return
	}

	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(hashtextextended($1,0))`, signupPhoneLock+attempt.phone); fail(w, err) {
		return
	}
	var owner string
	err := conn.QueryRow(ctx, `SELECT workspace_id FROM connections WHERE phone_id=$1`, attempt.phone).Scan(&owner)
	if !errors.Is(err, pgx.ErrNoRows) && fail(w, err) {
		return
	}
	if owner != "" && owner != a.Workspace {
		problem(w, 409, "This phone is already linked to another workspace.")
		return
	}
	if !signupAuthorized(ctx, w, conn, a) {
		return
	}
	token, err := s.unseal(attempt.secret)
	if fail(w, err) {
		return
	}
	display, err := s.verifySignupAssets(ctx, &attempt, string(token))
	if err != nil {
		s.signupProviderProblem(w, ctx, conn, attempt, err)
		return
	}
	attempt.DisplayPhone = display
	if _, err := conn.Exec(ctx, `UPDATE embedded_signup_attempts SET display_phone=$2 WHERE id=$1`, attempt.ID, display); fail(w, err) {
		return
	}
	if !s.finishSignupProvider(w, ctx, conn, &attempt, string(token), in.PIN, owner == a.Workspace) {
		return
	}
	if s.promoteSignup(w, ctx, conn, a, attempt, display) {
		attempt.State = "connected"
		respond(w, 200, attempt.public())
	}
}

type signupQuerier interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func signupAuthorized(ctx context.Context, w http.ResponseWriter, db signupQuerier, a actor) bool {
	var role string
	err := db.QueryRow(ctx, `SELECT m.role FROM workspace_members m JOIN sessions s ON s.user_id=m.user_id
		WHERE m.workspace_id=$1 AND m.user_id=$2 AND s.id=$3 AND s.expires_at>now()
		FOR SHARE OF m,s`, a.Workspace, a.ID, a.SessionID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && role != "owner" && role != "admin") {
		problem(w, 403, "An active owner or admin session is required.")
		return false
	}
	return !fail(w, err)
}

func (s *Server) promoteSignup(w http.ResponseWriter, ctx context.Context, conn *pgxpool.Conn, a actor, attempt signupAttempt, display string) bool {
	tx, err := conn.Begin(ctx)
	if fail(w, err) {
		return false
	}
	defer tx.Rollback(context.Background())
	if !signupAuthorized(ctx, w, tx, a) {
		return false
	}
	result, err := tx.Exec(ctx, `UPDATE embedded_signup_attempts SET state='connected',secret=NULL
		WHERE id=$1 AND state='registered' AND expires_at > now()`, attempt.ID)
	if fail(w, err) {
		return false
	}
	if result.RowsAffected() == 0 {
		problem(w, 410, "This Meta signup expired before the connection was saved.")
		return false
	}
	_, err = tx.Exec(ctx, `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status,display_phone,account_type,coexistence_attempt_id,coexistence_history)
		VALUES($1,'live',$2,$3,$4,'connected',$5,$6,CASE WHEN $6='coexistence' THEN $7::uuid END,CASE WHEN $6='coexistence' THEN 'pending' ELSE '' END)
		ON CONFLICT(workspace_id) DO UPDATE SET mode='live',phone_id=$2,waba_id=$3,secret=$4,status='connected',display_phone=$5,account_type=$6,
		coexistence_attempt_id=excluded.coexistence_attempt_id,coexistence_history=excluded.coexistence_history`,
		a.Workspace, attempt.phone, attempt.waba, attempt.secret, display, attempt.Type, attempt.ID)
	var conflict *pgconn.PgError
	if errors.As(err, &conflict) && conflict.Code == "23505" {
		problem(w, 409, "This phone is already linked to another workspace.")
		return false
	}
	if fail(w, err) {
		return false
	}
	if attempt.Type == "coexistence" {
		deadline := attempt.ExpiresAt.Add(23*time.Hour + 30*time.Minute)
		for _, syncType := range []string{"smb_app_state_sync", "history"} {
			args := coexistenceSyncArgs{Workspace: a.Workspace, Attempt: attempt.ID, Type: syncType, Deadline: deadline}
			if _, err = s.Jobs.InsertTx(ctx, tx, args, &river.InsertOpts{MaxAttempts: 3}); fail(w, err) {
				return false
			}
		}
	}
	// Other sessions cannot subsequently promote an attempt prepared for the
	// previous connection. The initiating session can replay this completion.
	if _, err = tx.Exec(ctx, `DELETE FROM embedded_signup_attempts WHERE workspace_id=$1 AND id<>$2`, a.Workspace, attempt.ID); fail(w, err) {
		return false
	}
	return !fail(w, tx.Commit(ctx))
}
