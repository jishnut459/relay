package support

import (
	"context"
	"net/http"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"

	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
)

// Meta's code for a payment problem. An empty balance is one cause; a missing or
// failing payment method is another, and Meta does not say which.
const paymentProblem = 131042

const paymentFailure = "Meta blocked this message because of a payment problem."

// sentTime is when a message left. Simulated messages may have no send time.
const sentTime = `coalesce(m.send_started_at,m.created_at)`

type paymentAlertEmailArgs struct {
	Workspace string    `json:"workspace"`
	User      string    `json:"user"`
	BlockedAt time.Time `json:"blocked_at"`
}

func (paymentAlertEmailArgs) Kind() string { return "payment_alert_email" }

type paymentAlertEmailWorker struct {
	river.WorkerDefaults[paymentAlertEmailArgs]
	s *Server
}

// openPaymentAlert records that Meta refused a message for payment, and emails
// each owner and admin once. It does nothing while an alert is open, for a
// message that left before the last alert was cleared, or for an old number.
func (s *Server) openPaymentAlert(ctx context.Context, tx pgx.Tx, workspace, message string) error {
	var blocked time.Time
	err := tx.QueryRow(ctx, `INSERT INTO payment_alerts AS p(workspace_id,waba_id,blocked_at)
		SELECT m.workspace_id,c.waba_id,now() FROM messages m JOIN connections c ON c.workspace_id=m.workspace_id
		WHERE m.workspace_id=$1 AND m.id=$2 AND c.status='connected' AND coalesce(nullif(m.send_phone_id,''),c.phone_id)=c.phone_id
		ON CONFLICT(workspace_id) DO UPDATE SET waba_id=excluded.waba_id,blocked_at=excluded.blocked_at,cleared_at=NULL
		WHERE p.waba_id<>excluded.waba_id
			OR p.cleared_at<(SELECT `+sentTime+` FROM messages m WHERE m.workspace_id=$1 AND m.id=$2)
		RETURNING blocked_at`, workspace, message).Scan(&blocked)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `SELECT user_id::text FROM workspace_members
		WHERE workspace_id=$1 AND role IN ('owner','admin') AND user_id IS NOT NULL`, workspace)
	if err != nil {
		return err
	}
	users, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, user := range users {
		args := paymentAlertEmailArgs{Workspace: workspace, User: user, BlockedAt: blocked}
		if _, err = s.Jobs.InsertTx(ctx, tx, args, &river.InsertOpts{MaxAttempts: 8}); err != nil {
			return err
		}
	}
	return s.audit(ctx, tx, workspace, "", "", "payment alert opened")
}

// updatePaymentAlert follows Meta's delivery reports for one message. Only a
// template shows that paid messages work again, because replies can be free.
func (s *Server) updatePaymentAlert(ctx context.Context, tx pgx.Tx, workspace, provider string) error {
	var message string
	var refused, arrived bool
	err := tx.QueryRow(ctx, `SELECT m.id,
		m.state='failed' AND EXISTS(SELECT 1 FROM delivery_events d WHERE d.provider_id=$2 AND d.phone_id=c.phone_id AND d.state='failed' AND d.error_code=$3),
		m.template_name<>'' AND EXISTS(SELECT 1 FROM delivery_events d WHERE d.provider_id=$2 AND d.phone_id=c.phone_id AND d.state IN ('sent','delivered','read'))
		FROM messages m JOIN connections c ON c.workspace_id=m.workspace_id
		WHERE m.workspace_id=$1 AND m.provider_id=$2`, workspace, provider, paymentProblem).Scan(&message, &refused, &arrived)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if refused {
		return s.openPaymentAlert(ctx, tx, workspace, message)
	}
	if !arrived {
		return nil
	}
	tag, err := tx.Exec(ctx, `UPDATE payment_alerts p SET cleared_at=now() FROM messages m
		WHERE p.workspace_id=$1 AND p.cleared_at IS NULL AND m.workspace_id=$1 AND m.id=$2 AND `+sentTime+`>p.blocked_at`, workspace, message)
	if err != nil || tag.RowsAffected() == 0 {
		return err
	}
	return s.audit(ctx, tx, workspace, "", "", "payment alert cleared")
}

// clearPaymentAlert is for an owner or admin who fixed the payment in Meta.
func (s *Server) clearPaymentAlert(w http.ResponseWriter, r *http.Request, a actor) {
	tx, err := s.Pool.Begin(r.Context())
	if fail(w, err) {
		return
	}
	defer tx.Rollback(r.Context())
	tag, err := tx.Exec(r.Context(), `UPDATE payment_alerts SET cleared_at=now() WHERE workspace_id=$1 AND cleared_at IS NULL`, a.Workspace)
	if fail(w, err) {
		return
	}
	if tag.RowsAffected() > 0 && fail(w, s.audit(r.Context(), tx, a.Workspace, "", a.ID, "payment alert cleared")) {
		return
	}
	if fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (w *paymentAlertEmailWorker) Work(ctx context.Context, j *river.Job[paymentAlertEmailArgs]) error {
	s := w.s
	var address, business, waba string
	// Skip people who lost the role, and alerts that ended before the email left.
	err := s.Pool.QueryRow(ctx, `SELECT m.email,w.name,p.waba_id FROM payment_alerts p
		JOIN workspaces w ON w.id=p.workspace_id
		JOIN workspace_members m ON m.workspace_id=p.workspace_id
		WHERE p.workspace_id=$1 AND p.cleared_at IS NULL AND p.blocked_at=$3
			AND m.user_id=$2 AND m.role IN ('owner','admin')`, j.Args.Workspace, j.Args.User, j.Args.BlockedAt).Scan(&address, &business, &waba)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	email, err := identity.PaymentBlockedEmail(business, metaBillingURL(waba))
	if err != nil {
		return err
	}
	return identity.SendEmail(ctx, s.Mailer, s.Local, s.SMTP, address, email)
}

// metaBillingURL opens the billing page of one WhatsApp account. The frontend
// builds the same address in lib/meta-billing.ts.
func metaBillingURL(waba string) string {
	const hub = "https://business.facebook.com/billing_hub/accounts/"
	if !digits(waba) {
		return hub
	}
	return hub + "details/?" + url.Values{"asset_id": {waba}, "account_type": {"whatsapp-business-account"}}.Encode()
}
