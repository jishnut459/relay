package support

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
)

// Meta accepts voice messages and videos up to 16 MB.
const maxAttachment = 16 << 20

type mediaSource struct {
	ID      string `json:"id"`
	MIME    string `json:"mime_type"`
	SHA256  string `json:"sha256"`
	Caption string `json:"caption,omitempty"`
	// Only documents have a name, and only voice recordings set Voice.
	FileName string `json:"filename,omitempty"`
	Voice    bool   `json:"voice,omitempty"`
}

type MediaArgs struct {
	Workspace string `json:"workspace"`
	Message   string `json:"message"`
}

func (MediaArgs) Kind() string { return "support_media" }

type mediaWorker struct {
	river.WorkerDefaults[MediaArgs]
	s *Server
}

func (w *mediaWorker) NextRetry(j *river.Job[MediaArgs]) time.Time {
	return time.Now().Add(time.Duration(1<<min(j.Attempt, 6)) * time.Second)
}

type attachmentError struct {
	detail    string
	permanent bool
}

func (e attachmentError) Error() string     { return e.detail }
func invalidAttachment(detail string) error { return attachmentError{detail, true} }

// Trying again cannot help with a file over the limit.
var errAttachmentTooLarge = attachmentError{"This file is larger than 16 MB, so it was not saved. Ask the customer for a smaller file.", true}

func digestMatches(expected string, data []byte) bool {
	sum := sha256.Sum256(data)
	b, err := hex.DecodeString(expected)
	if err != nil || len(b) != sha256.Size {
		b, err = base64.StdEncoding.DecodeString(expected)
	}
	return err == nil && len(b) == sha256.Size && string(b) == string(sum[:])
}

// Metadata lookup is scoped to the receiving phone. Only Meta's attachment host
// is allowed for the credential-bearing download, and redirects are never followed.
func (s *Server) downloadInbound(ctx context.Context, source mediaSource, phone, token string) ([]byte, string, error) {
	if !digits(source.ID) || !digits(phone) {
		return nil, "", invalidAttachment("Invalid attachment identifier")
	}
	ctx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	var meta struct {
		ID, URL, SHA256 string
		MIME            string      `json:"mime_type"`
		Size            json.Number `json:"file_size"`
	}
	if err := s.graph(ctx, "GET", source.ID+"?phone_number_id="+url.QueryEscape(phone), token, nil, "", &meta); err != nil {
		var pe providerError
		permanent := errors.As(err, &pe) && pe.status >= 400 && pe.status < 500 && pe.status != 429
		return nil, "", attachmentError{"Meta attachment lookup failed. Check the connection and retry.", permanent}
	}
	size, err := meta.Size.Int64()
	if err != nil || size < 1 {
		return nil, "", invalidAttachment("Attachment has an invalid size")
	}
	if size > maxAttachment {
		return nil, "", errAttachmentTooLarge
	}
	meta.MIME = baseType(meta.MIME)
	if meta.ID != source.ID || !supportedAttachment(meta.MIME) || (source.MIME != "" && baseType(source.MIME) != meta.MIME) {
		return nil, "", invalidAttachment("Attachment type or identity could not be verified")
	}
	u, err := url.Parse(meta.URL)
	if err != nil || len(meta.URL) > 4096 || u.Scheme != "https" || u.Host != "lookaside.fbsbx.com" || u.User != nil || u.Fragment != "" || u.Path != "/whatsapp_business/attachments/" {
		return nil, "", invalidAttachment("Meta returned an untrusted attachment location")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", u.String(), nil)
	if err != nil {
		return nil, "", invalidAttachment("Invalid attachment location")
	}
	req.Header.Set("Authorization", "Bearer "+token)
	client := http.Client{Timeout: 20 * time.Second}
	if s.HTTPClient != nil {
		client = *s.HTTPClient
	}
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, err := client.Do(req)
	if err != nil {
		return nil, "", attachmentError{"Attachment download interrupted. Retrying automatically.", false}
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		// An expired signed URL is retried by obtaining fresh metadata next time.
		return nil, "", attachmentError{"Meta attachment download failed. Retry after checking the connection.", res.StatusCode >= 300 && res.StatusCode < 400}
	}
	if res.ContentLength > maxAttachment {
		return nil, "", errAttachmentTooLarge
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, maxAttachment+1))
	if err != nil {
		return nil, "", attachmentError{"Attachment download interrupted. Retrying automatically.", false}
	}
	ct := baseType(res.Header.Get("Content-Type"))
	if len(data) > maxAttachment || int64(len(data)) != size || ct != meta.MIME || !attachmentMatches(meta.MIME, data) {
		return nil, "", invalidAttachment("Attachment size or file type could not be verified")
	}
	if !digestMatches(meta.SHA256, data) || (source.SHA256 != "" && !digestMatches(source.SHA256, data)) {
		return nil, "", invalidAttachment("Attachment checksum could not be verified")
	}
	return data, ct, nil
}

func (w *mediaWorker) Work(ctx context.Context, j *river.Job[MediaArgs]) error {
	s := w.s
	var sourceJSON, secret []byte
	var conversation, state, mode, phone, status string
	err := s.Pool.QueryRow(ctx, `SELECT m.media_source,m.media_state,m.conversation_id,c.mode,c.phone_id,c.status,c.secret FROM messages m JOIN connections c ON c.workspace_id=m.workspace_id WHERE m.workspace_id=$1 AND m.id=$2 AND m.direction='inbound'`, j.Args.Workspace, j.Args.Message).Scan(&sourceJSON, &state, &conversation, &mode, &phone, &status, &secret)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	if state != "pending" {
		return nil
	}
	var source mediaSource
	var data []byte
	var ct string
	err = json.Unmarshal(sourceJSON, &source)
	if err != nil {
		err = invalidAttachment("Invalid saved attachment metadata")
	}
	if err == nil && status != "connected" {
		err = invalidAttachment("WhatsApp is disconnected. Reconnect before retrying the attachment.")
	}
	if err == nil {
		if mode == "fake" && s.Local {
			err = s.Pool.QueryRow(ctx, `SELECT data,content_type FROM media WHERE workspace_id=$1 AND id=$2`, j.Args.Workspace, source.ID).Scan(&data, &ct)
			if err != nil {
				err = invalidAttachment("Simulated attachment not found")
			}
		} else if mode == "live" {
			var token []byte
			token, err = s.unseal(secret)
			if err == nil {
				data, ct, err = s.downloadInbound(ctx, source, phone, string(token))
			} else {
				err = invalidAttachment("Connection credentials could not be read")
			}
		} else {
			err = invalidAttachment("Attachment provider is unavailable")
		}
	}
	if err != nil {
		var ae attachmentError
		terminal := errors.As(err, &ae) && ae.permanent || j.Attempt >= 4
		if !terminal {
			return err
		}
		state := "failed"
		if err == errAttachmentTooLarge {
			state = "unsupported"
		}
		return s.finishInboundMedia(ctx, j.Args, conversation, nil, "", state, err.Error(), secret)
	}
	err = s.finishInboundMedia(ctx, j.Args, conversation, data, ct, "ready", "", secret)
	if err != nil && j.Attempt >= 4 {
		return s.finishInboundMedia(ctx, j.Args, conversation, nil, "", "failed", "Attachment could not be saved. Check the connection and retry.", secret)
	}
	return err
}

func (s *Server) finishInboundMedia(ctx context.Context, args MediaArgs, conversation string, data []byte, ct, state, failure string, originalSecret []byte) error {
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, args.Workspace, conversation); err != nil {
		return err
	}
	var current string
	if err = tx.QueryRow(ctx, `SELECT media_state FROM messages WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, args.Workspace, args.Message).Scan(&current); err != nil {
		return err
	}
	if current != "pending" {
		return nil
	}
	var mediaID any
	if state == "ready" {
		var valid bool
		if err = tx.QueryRow(ctx, `SELECT status='connected' AND secret=$2 FROM connections WHERE workspace_id=$1 FOR SHARE`, args.Workspace, originalSecret).Scan(&valid); err != nil {
			return err
		}
		if !valid {
			return attachmentError{"Connection changed while downloading attachment", false}
		}
		var id string
		if err = tx.QueryRow(ctx, `INSERT INTO media(workspace_id,content_type,data) VALUES($1,$2,$3) RETURNING id`, args.Workspace, ct, data).Scan(&id); err != nil {
			return err
		}
		mediaID = id
	}
	if _, err = tx.Exec(ctx, `UPDATE messages SET media_id=$3,media_state=$4,media_failure=$5 WHERE workspace_id=$1 AND id=$2`, args.Workspace, args.Message, mediaID, state, failure); err != nil {
		return err
	}
	if err = s.audit(ctx, tx, args.Workspace, conversation, "", "attachment "+state); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (s *Server) retryInboundMedia(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	id := r.PathValue("message")
	if !uuid(id) {
		problem(w, 404, "Attachment not found")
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
	var state string
	err = tx.QueryRow(r.Context(), `SELECT media_state FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND id=$3 AND direction='inbound' FOR UPDATE`, a.Workspace, r.PathValue("conversation"), id).Scan(&state)
	if err == pgx.ErrNoRows {
		problem(w, 404, "Attachment not found")
		return
	}
	if fail(w, err) {
		return
	}
	if state != "failed" {
		problem(w, 409, "Only failed attachments can be retried")
		return
	}
	var connected bool
	err = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM connections WHERE workspace_id=$1 AND status='connected' AND (mode='live' OR $2))`, a.Workspace, s.Local).Scan(&connected)
	if fail(w, err) {
		return
	}
	if !connected {
		problem(w, 409, "Connect WhatsApp before retrying attachments")
		return
	}
	if _, err = tx.Exec(r.Context(), `UPDATE messages SET media_state='pending',media_failure='' WHERE workspace_id=$1 AND id=$2`, a.Workspace, id); fail(w, err) {
		return
	}
	if _, err = s.Jobs.InsertTx(r.Context(), tx, MediaArgs{Workspace: a.Workspace, Message: id}, &river.InsertOpts{MaxAttempts: 4}); fail(w, err) {
		return
	}
	if fail(w, s.audit(r.Context(), tx, a.Workspace, r.PathValue("conversation"), a.ID, "attachment retry")) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(http.StatusAccepted)
}
