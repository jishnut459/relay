package support

import (
	"context"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
)

type uncertainSendError struct{}

func (uncertainSendError) Error() string {
	return "Delivery is uncertain. Check the recipient or provider records before sending again."
}

// Commit intent before the external message POST. A reclaimed job that finds
// sending must reconcile instead of repeating a potentially accepted request.
func (s *Server) beginSend(ctx context.Context, args SendArgs, conversation, phone, waba string, secret []byte) (bool, error) {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return false, err
	}
	defer tx.Rollback(ctx)
	if err = lockWorkspace(ctx, tx, args.Workspace); err != nil {
		return false, err
	}
	if _, err = tx.Exec(ctx, `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, args.Workspace, conversation); err != nil {
		return false, err
	}
	var valid bool
	if err = tx.QueryRow(ctx, `SELECT status='connected' AND phone_id=$2 AND waba_id=$3 AND secret=$4 FROM connections WHERE workspace_id=$1 FOR SHARE`, args.Workspace, phone, waba, secret).Scan(&valid); err != nil {
		return false, err
	}
	if !valid {
		return false, sendPolicyError("WhatsApp connection changed before sending. Send a new reply after reconnecting.")
	}
	tag, err := tx.Exec(ctx, `UPDATE messages SET state='sending',send_started_at=now(),send_phone_id=$3,failure='' WHERE workspace_id=$1 AND id=$2 AND state IN ('queued','retrying')`, args.Workspace, args.Message, phone)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() == 0 {
		return false, nil
	}
	if err = s.audit(ctx, tx, args.Workspace, conversation, "", "message sending"); err != nil {
		return false, err
	}
	return true, tx.Commit(ctx)
}

func (s *Server) uncertainSend(ctx context.Context, args SendArgs, conversation string) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, args.Workspace, conversation); err != nil {
		return err
	}
	tag, err := tx.Exec(ctx, `UPDATE messages SET state='uncertain',failure=$3 WHERE workspace_id=$1 AND id=$2 AND state='sending'`, args.Workspace, args.Message, (uncertainSendError{}).Error())
	if err != nil {
		return err
	}
	if tag.RowsAffected() > 0 {
		if err = recordAutomationSendFailure(ctx, tx, args.Workspace, args.Message); err != nil {
			return err
		}
		if err = s.audit(ctx, tx, args.Workspace, conversation, "", "message delivery uncertain"); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

// Only signed events routed by the connected phone reach this function. Require
// matching workspace, original phone, recipient and recorded intent as well.
func (s *Server) correlateDelivery(ctx context.Context, tx pgx.Tx, workspace, phone, provider, opaque, recipient string) error {
	if !strings.HasPrefix(opaque, "support:") {
		return nil
	}
	id := strings.TrimPrefix(opaque, "support:")
	if !uuid(id) || recipient == "" {
		return nil
	}
	var conversation string
	err := tx.QueryRow(ctx, `SELECT c.id FROM messages m JOIN conversations c ON c.workspace_id=m.workspace_id AND c.id=m.conversation_id JOIN contacts p ON p.workspace_id=c.workspace_id AND p.id=c.contact_id WHERE m.workspace_id=$1 AND m.id=$2 AND m.direction='outbound' AND m.send_started_at IS NOT NULL AND m.send_phone_id=$3 AND p.phone=$4 FOR UPDATE OF c`, workspace, id, phone, recipient).Scan(&conversation)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `UPDATE messages SET provider_id=$3 WHERE workspace_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3) AND NOT EXISTS(SELECT 1 FROM messages other WHERE other.provider_id=$3 AND other.id<>$2::uuid)`, workspace, id, provider)
	return err
}

func (s *Server) resolveSend(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	id := r.PathValue("message")
	if !uuid(id) {
		problem(w, 404, "Message not found")
		return
	}
	var in struct {
		Outcome   string `json:"outcome"`
		Confirmed bool   `json:"confirmed"`
	}
	if !decode(w, r, &in) {
		return
	}
	if !in.Confirmed || (in.Outcome != "received" && in.Outcome != "not_sent") {
		problem(w, 400, "Confirm that you checked the recipient or provider records and select an outcome")
		return
	}
	tx, err := s.Pool.Begin(r.Context())
	if fail(w, err) {
		return
	}
	defer tx.Rollback(r.Context())
	if _, err = tx.Exec(r.Context(), `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, a.Workspace, r.PathValue("conversation")); fail(w, err) {
		return
	}
	state, failure := "confirmed", ""
	if in.Outcome == "not_sent" {
		state, failure = "failed", "A teammate confirmed this message was not sent"
	}
	tag, err := tx.Exec(r.Context(), `UPDATE messages SET state=$4,failure=$5 WHERE workspace_id=$1 AND conversation_id=$2 AND id=$3 AND direction='outbound' AND state='uncertain'`, a.Workspace, r.PathValue("conversation"), id, state, failure)
	if fail(w, err) {
		return
	}
	if tag.RowsAffected() == 0 {
		problem(w, 409, "Only uncertain messages can be resolved; refresh the conversation")
		return
	}
	if fail(w, s.audit(r.Context(), tx, a.Workspace, r.PathValue("conversation"), a.ID, "delivery manually confirmed "+in.Outcome)) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
