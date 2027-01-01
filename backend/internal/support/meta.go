package support

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
)

var graphVersion = regexp.MustCompile(`^v[0-9]+\.0$`)

type SendArgs struct {
	Workspace string `json:"workspace"`
	Message   string `json:"message"`
}

func (SendArgs) Kind() string { return "support_send" }

type EventArgs struct {
	ID string `json:"id"`
}

func (EventArgs) Kind() string { return "support_event" }

type sendWorker struct {
	river.WorkerDefaults[SendArgs]
	s *Server
}
type eventWorker struct {
	river.WorkerDefaults[EventArgs]
	s *Server
}

func (w *sendWorker) NextRetry(j *river.Job[SendArgs]) time.Time {
	return time.Now().Add(time.Duration(1<<min(j.Attempt, 6)) * time.Second)
}
func (w *eventWorker) Work(ctx context.Context, j *river.Job[EventArgs]) error {
	return w.s.processEvent(ctx, j.Args.ID)
}
func (s *Server) Queue(ctx context.Context, start bool) error {
	driver := riverpgxv5.New(s.Pool)
	m, e := rivermigrate.New(driver, nil)
	if e != nil {
		return e
	}
	if _, e = m.Migrate(ctx, rivermigrate.DirectionUp, nil); e != nil {
		return e
	}
	workers := river.NewWorkers()
	river.AddWorker(workers, &sendWorker{s: s})
	river.AddWorker(workers, &eventWorker{s: s})
	river.AddWorker(workers, &mediaWorker{s: s})
	river.AddWorker(workers, &routingTimeoutWorker{})
	river.AddWorker(workers, &routingSweepWorker{s: s})
	river.AddWorker(workers, &signupPruneWorker{s: s})
	river.AddWorker(workers, &coexistenceSyncWorker{s: s})
	river.AddWorker(workers, &paymentAlertEmailWorker{s: s})
	cfg := &river.Config{Workers: workers}
	if start {
		cfg.Queues = map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: 4}}
		cfg.PeriodicJobs = []*river.PeriodicJob{river.NewPeriodicJob(river.PeriodicInterval(time.Minute),
			func() (river.JobArgs, *river.InsertOpts) { return signupPruneArgs{}, nil },
			&river.PeriodicJobOpts{RunOnStart: true}),
			river.NewPeriodicJob(river.PeriodicInterval(time.Minute),
				func() (river.JobArgs, *river.InsertOpts) { return routingSweepArgs{}, nil },
				&river.PeriodicJobOpts{RunOnStart: true})}
	}
	s.Jobs, e = river.NewClient(driver, cfg)
	if e != nil {
		return e
	}
	if start {
		return s.Jobs.Start(ctx)
	}
	return nil
}
func (s *Server) connection(w http.ResponseWriter, r *http.Request, a actor) {
	var mode, phone, waba, status, accountType, history string
	var blocked bool
	e := s.Pool.QueryRow(r.Context(), `SELECT mode,phone_id,waba_id,status,account_type,coexistence_history,
		status='connected' AND EXISTS(SELECT 1 FROM payment_alerts p WHERE p.workspace_id=c.workspace_id AND p.waba_id=c.waba_id AND p.cleared_at IS NULL)
		FROM connections c WHERE workspace_id=$1`, a.Workspace).Scan(&mode, &phone, &waba, &status, &accountType, &history, &blocked)
	if e == pgx.ErrNoRows {
		respond(w, 200, map[string]any{"status": "disconnected", "local": s.Local})
		return
	}
	if fail(w, e) {
		return
	}
	out := map[string]any{"mode": mode, "phone_id": phone, "waba_id": waba, "status": status, "local": s.Local, "account_type": accountType, "history_sync": history}
	if a.Role != "agent" {
		out["payment_blocked"] = blocked
	}
	respond(w, 200, out)
}
func (s *Server) connect(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		Mode  string `json:"mode"`
		Phone string `json:"phone_id"`
		WABA  string `json:"waba_id"`
		Token string `json:"token"`
	}
	if !decode(w, r, &in) {
		return
	}
	displayPhone := ""
	if in.Mode == "fake" {
		if !s.Local {
			problem(w, 403, "Simulator only available locally")
			return
		}
		in.Phone = "fake-" + a.Workspace
		in.Token = "fake"
	} else if in.Mode == "live" {
		if s.Local {
			problem(w, 409, "Live credentials require non-local mode and an explicit encryption key")
			return
		}
		if !s.liveSetup().Ready {
			problem(w, 409, "Live connection setup is incomplete. Review the connection checklist before entering credentials.")
			return
		}
		if !digits(in.Phone) || !digits(in.WABA) || len(in.Token) < 20 || len(in.Token) > 4096 || strings.ContainsAny(in.Token, "\r\n") {
			problem(w, 400, "Provide numeric phone and WhatsApp business account IDs, and an access token of 20–4096 bytes.")
			return
		}
	} else {
		problem(w, 400, "Choose fake or live mode")
		return
	}
	secret, e := s.seal([]byte(in.Token))
	if fail(w, e) {
		return
	}
	tx, ok := s.connectionTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	if in.Mode == "live" {
		if _, e = tx.Exec(r.Context(), `SELECT pg_advisory_xact_lock(hashtextextended($1,0))`, signupPhoneLock+in.Phone); fail(w, e) {
			return
		}
		var other bool
		e = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM connections WHERE phone_id=$1 AND workspace_id<>$2)`, in.Phone, a.Workspace).Scan(&other)
		if fail(w, e) {
			return
		}
		if other {
			problem(w, 409, "This phone is already linked to another workspace.")
			return
		}
		displayPhone, e = s.verifyLiveConnection(r.Context(), in.Phone, in.WABA, in.Token)
		if e != nil {
			connectionProblem(w, e)
			return
		}
	}
	_, e = tx.Exec(r.Context(), `INSERT INTO connections(workspace_id,mode,phone_id,waba_id,secret,status,display_phone,account_type) VALUES($1,$2,$3,$4,$5,'connected',$6,'dedicated') ON CONFLICT(workspace_id) DO UPDATE SET mode=$2,phone_id=$3,waba_id=$4,secret=$5,status='connected',display_phone=$6,account_type='dedicated'`, a.Workspace, in.Mode, in.Phone, in.WABA, secret, displayPhone)
	var conflict *pgconn.PgError
	if errors.As(e, &conflict) && conflict.Code == "23505" {
		problem(w, 409, "This phone is already linked to another workspace. Use that workspace or ask your administrator to resolve ownership.")
		return
	}
	if fail(w, e) {
		return
	}
	if _, e = tx.Exec(r.Context(), `DELETE FROM embedded_signup_attempts WHERE workspace_id=$1`, a.Workspace); !fail(w, e) && !fail(w, tx.Commit(r.Context())) {
		w.WriteHeader(204)
	}
}
func digits(v string) bool {
	if len(v) < 1 || len(v) > 40 {
		return false
	}
	for _, c := range v {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}
func (s *Server) disconnect(w http.ResponseWriter, r *http.Request, a actor) {
	tx, ok := s.connectionTransaction(w, r, a)
	if !ok {
		return
	}
	defer tx.Rollback(r.Context())
	_, e := tx.Exec(r.Context(), `UPDATE connections SET status='disconnected',secret='' WHERE workspace_id=$1`, a.Workspace)
	if fail(w, e) {
		return
	}
	if _, e = tx.Exec(r.Context(), `DELETE FROM embedded_signup_attempts WHERE workspace_id=$1`, a.Workspace); !fail(w, e) && !fail(w, tx.Commit(r.Context())) {
		w.WriteHeader(204)
	}
}
func (s *Server) challenge(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if s.VerifyToken == "" || q.Get("hub.mode") != "subscribe" || !hmac.Equal([]byte(q.Get("hub.verify_token")), []byte(s.VerifyToken)) {
		problem(w, 403, "Verification failed")
		return
	}
	_, _ = io.WriteString(w, q.Get("hub.challenge"))
}
func validSignature(secret string, body []byte, signature string) bool {
	if secret == "" {
		return false
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write(body)
	expected := "sha256=" + hex.EncodeToString(mac.Sum(nil))
	return hmac.Equal([]byte(expected), []byte(signature))
}
func (s *Server) webhook(w http.ResponseWriter, r *http.Request) {
	body, e := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
	if e != nil {
		problem(w, 413, "Webhook too large")
		return
	}
	if !validSignature(s.AppSecret, body, r.Header.Get("X-Hub-Signature-256")) {
		problem(w, 401, "Invalid signature")
		return
	}
	if !json.Valid(body) {
		problem(w, 400, "Invalid webhook JSON")
		return
	}
	if fail(w, s.ingest(r.Context(), body)) {
		return
	}
	w.WriteHeader(200)
}
func (s *Server) ingest(ctx context.Context, body []byte) error {
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	if e = s.ingestTx(ctx, tx, body); e != nil {
		return e
	}
	return tx.Commit(ctx)
}
func (s *Server) ingestTx(ctx context.Context, tx pgx.Tx, body []byte) error {
	hash := sha256.Sum256(body)
	var id string
	e := tx.QueryRow(ctx, `INSERT INTO webhook_events(digest,payload) VALUES($1,$2) ON CONFLICT(digest) DO NOTHING RETURNING id`, hex.EncodeToString(hash[:]), body).Scan(&id)
	if e == pgx.ErrNoRows {
		return nil
	}
	if e != nil {
		return e
	}
	if _, e = s.Jobs.InsertTx(ctx, tx, EventArgs{ID: id}, &river.InsertOpts{MaxAttempts: 8}); e != nil {
		return e
	}
	return nil
}

type metaValue struct {
	CoexistenceEvent string `json:"event"`
	WABAInfo         struct {
		ID string `json:"waba_id"`
	} `json:"waba_info"`
	Echoes    []coexistenceMessage `json:"message_echoes"`
	History   []coexistenceHistory `json:"history"`
	StateSync []coexistenceContact `json:"state_sync"`
	Metadata  struct {
		Phone        string `json:"phone_number_id"`
		DisplayPhone string `json:"display_phone_number"`
	} `json:"metadata"`
	Contacts []struct {
		Profile struct {
			Name string `json:"name"`
		} `json:"profile"`
	} `json:"contacts"`
	Messages []struct {
		ID        string `json:"id"`
		From      string `json:"from"`
		Timestamp string `json:"timestamp"`
		Type      string `json:"type"`
		Text      struct {
			Body string `json:"body"`
		} `json:"text"`
		Image    *mediaSource    `json:"image"`
		Document *mediaSource    `json:"document"`
		Audio    *mediaSource    `json:"audio"`
		Video    *mediaSource    `json:"video"`
		Sticker  *mediaSource    `json:"sticker"`
		Location *sharedLocation `json:"location"`
		Contacts []metaContact   `json:"contacts"`
		// Context names the message that this one replies to.
		Context struct {
			ID string `json:"id"`
		} `json:"context"`
		// Button is a tap on a template's quick reply.
		Button struct {
			Text string `json:"text"`
		} `json:"button"`
		Interactive struct {
			Button struct {
				Title string `json:"title"`
			} `json:"button_reply"`
			List struct {
				Title string `json:"title"`
			} `json:"list_reply"`
		} `json:"interactive"`
	} `json:"messages"`
	Statuses []struct {
		ID        string `json:"id"`
		Status    string `json:"status"`
		Opaque    string `json:"biz_opaque_callback_data"`
		Recipient string `json:"recipient_id"`
		Errors    []struct {
			Code int `json:"code"`
		} `json:"errors"`
	} `json:"statuses"`
}
type envelope struct {
	Object string `json:"object"`
	Entry  []struct {
		ID      string `json:"id"`
		Changes []struct {
			Field string    `json:"field"`
			Value metaValue `json:"value"`
		} `json:"changes"`
	} `json:"entry"`
}

func (s *Server) processEvent(ctx context.Context, id string) error {
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	var payload []byte
	var processed *time.Time
	e = tx.QueryRow(ctx, `SELECT payload,processed_at FROM webhook_events WHERE id=$1 FOR UPDATE`, id).Scan(&payload, &processed)
	if e != nil || processed != nil {
		return e
	}
	var env envelope
	if e = json.Unmarshal(payload, &env); e != nil {
		return river.JobCancel(e)
	}
	// One webhook can span accounts. Acquire workspace locks in UUID order
	// before taking any conversation locks.
	phones, accounts := []string{}, []string{}
	for _, entry := range env.Entry {
		for _, change := range entry.Changes {
			phones = append(phones, change.Value.Metadata.Phone)
			if change.Field == "account_update" && change.Value.CoexistenceEvent == "PARTNER_REMOVED" && digits(change.Value.WABAInfo.ID) {
				accounts = append(accounts, change.Value.WABAInfo.ID)
			}
		}
	}
	rows, e := tx.Query(ctx, `SELECT w.id,c.phone_id FROM workspaces w JOIN connections c ON c.workspace_id=w.id
		WHERE c.status='connected' AND (c.phone_id=ANY($1) OR (c.account_type='coexistence' AND c.waba_id=ANY($2)))
		ORDER BY w.id FOR NO KEY UPDATE OF w`, phones, accounts)
	if e != nil {
		return e
	}
	workspaces := make(map[string]string)
	for rows.Next() {
		var id, phone string
		if e = rows.Scan(&id, &phone); e != nil {
			rows.Close()
			return e
		}
		workspaces[phone] = id
	}
	if e = rows.Err(); e != nil {
		return e
	}
	for _, entry := range env.Entry {
		for _, change := range entry.Changes {
			v := change.Value
			if change.Field == "account_update" && v.CoexistenceEvent == "PARTNER_REMOVED" && digits(v.WABAInfo.ID) {
				if _, e = tx.Exec(ctx, `WITH disconnected AS (
					UPDATE connections SET status='disconnected',secret=''
					WHERE waba_id=$1 AND mode='live' AND account_type='coexistence' AND status='connected'
					RETURNING workspace_id
				) INSERT INTO audit(workspace_id,action)
				SELECT workspace_id,'WhatsApp Business app disconnected' FROM disconnected`, v.WABAInfo.ID); e != nil {
					return e
				}
				continue
			}
			workspace := workspaces[v.Metadata.Phone]
			if workspace == "" {
				continue
			}
			var mode, accountType, waba string
			e = tx.QueryRow(ctx, `SELECT mode,account_type,waba_id FROM connections WHERE workspace_id=$1 AND phone_id=$2 AND status='connected'`, workspace, v.Metadata.Phone).Scan(&mode, &accountType, &waba)
			if e == pgx.ErrNoRows {
				continue
			}
			if e != nil {
				return e
			}
			if mode == "fake" && !s.Local {
				continue
			}
			if mode == "live" && (entry.ID != "" || accountType == "coexistence") && entry.ID != waba {
				continue
			}
			switch change.Field {
			case "smb_message_echoes", "smb_app_state_sync", "history":
				if mode == "live" && accountType == "coexistence" {
					if e = s.processCoexistence(ctx, tx, workspace, change.Field, v); e != nil {
						return e
					}
				}
				continue
			}
			if mode == "live" && routablePhone(v.Metadata.DisplayPhone) != "" {
				if _, e = tx.Exec(ctx, `UPDATE connections SET display_phone=$2 WHERE workspace_id=$1`, workspace, v.Metadata.DisplayPhone); e != nil {
					return e
				}
			}
			for _, m := range v.Messages {
				if m.ID == "" || m.From == "" || len(m.ID) > 300 || len(m.From) > 100 {
					continue
				}
				name := m.From
				if len(v.Contacts) > 0 && v.Contacts[0].Profile.Name != "" {
					name = v.Contacts[0].Profile.Name
				}
				body := m.Text.Body
				var source *mediaSource
				switch m.Type {
				case "image":
					source = m.Image
				case "document":
					source = m.Document
				case "audio":
					source = m.Audio
				case "video":
					source = m.Video
				case "sticker":
					source = m.Sticker
				}
				mediaState, mediaFailure := "", ""
				details := messageDetails{}
				var sourceJSON []byte
				if source != nil {
					source.MIME = baseType(source.MIME)
					body = source.Caption
					details.FileName, details.Voice = attachmentName(source.FileName, source.MIME), source.Voice
					sourceJSON, _ = json.Marshal(mediaSource{ID: source.ID, MIME: source.MIME, SHA256: source.SHA256})
					mediaState = "pending"
					if !supportedAttachment(source.MIME) {
						mediaState, mediaFailure = "unsupported", "Relay cannot open this type of file. Ask the customer to send a PDF or a picture."
					} else if len(source.ID) > 100 || len(source.MIME) > 100 || len(source.SHA256) > 100 || source.ID == "" {
						mediaState, mediaFailure = "failed", "Invalid attachment metadata"
					}
				}
				if m.Type == "button" {
					body = m.Button.Text
				}
				if m.Type == "interactive" {
					body = m.Interactive.Button.Title
					if body == "" {
						body = m.Interactive.List.Title
					}
				}
				if m.Type == "location" && m.Location.valid() {
					details.Location = m.Location
				}
				if m.Type == "contacts" {
					details.Contacts = sharedContacts(m.Contacts)
				}
				if body == "" {
					body = "[" + m.Type + " message]"
					if details.Voice {
						body = "[voice message]"
					}
				}
				replyTo := m.Context.ID
				if len(replyTo) > 300 {
					replyTo = ""
				}
				detailsJSON, _ := json.Marshal(details)
				if len(body) > 4096 {
					body = body[:4096]
				}
				// A retry with an already accepted provider ID must not create a
				// conversation or change its routing state.
				var duplicate bool
				if e = tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM messages WHERE provider_id=$1 AND workspace_id=$2)`, m.ID, workspace).Scan(&duplicate); e != nil {
					return e
				}
				if duplicate {
					continue
				}
				chat := routingChat{workspace: workspace}
				var contact, status string
				if e = tx.QueryRow(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$3) ON CONFLICT(workspace_id,phone) DO UPDATE SET name=excluded.name RETURNING id`, workspace, m.From, name).Scan(&contact); e != nil {
					return e
				}
				e = tx.QueryRow(ctx, `INSERT INTO conversations(workspace_id,contact_id) VALUES($1,$2)
					ON CONFLICT(workspace_id,contact_id) DO NOTHING RETURNING id`, workspace, contact).Scan(&chat.id)
				first := e == nil
				if e == pgx.ErrNoRows {
					e = tx.QueryRow(ctx, `SELECT id,status,coalesce(team_id::text,''),coalesce(assigned_to::text,'')
						FROM conversations WHERE workspace_id=$1 AND contact_id=$2 FOR UPDATE`, workspace, contact).
						Scan(&chat.id, &status, &chat.team, &chat.assignee)
				}
				if e != nil {
					return e
				}
				var message string
				e = tx.QueryRow(ctx, `INSERT INTO messages(workspace_id,conversation_id,direction,body,provider_id,media_source,media_state,media_failure,connection_mode,connection_phone_id,details,reply_to) VALUES($1,$2,'inbound',$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT(provider_id) DO NOTHING RETURNING id`, workspace, chat.id, body, m.ID, sourceJSON, mediaState, mediaFailure, mode, v.Metadata.Phone, detailsJSON, replyTo).Scan(&message)
				if e == pgx.ErrNoRows {
					continue
				}
				if e != nil {
					return e
				}
				if mediaState == "pending" {
					if _, e = s.Jobs.InsertTx(ctx, tx, MediaArgs{Workspace: workspace, Message: message}, &river.InsertOpts{MaxAttempts: 4}); e != nil {
						return e
					}
				}
				timestamp := time.Now()
				if n, e := strconv.ParseInt(m.Timestamp, 10, 64); e == nil {
					timestamp = time.Unix(n, 0)
					if timestamp.After(time.Now()) {
						timestamp = time.Now()
					}
				}
				if e = s.routeInbound(ctx, tx, chat, message, first, status == "closed", timestamp); e != nil {
					return e
				}
				if e = s.audit(ctx, tx, workspace, chat.id, "", "inbound received"); e != nil {
					return e
				}
			}
			for _, st := range v.Statuses {
				if st.ID == "" || len(st.ID) > 300 {
					continue
				}
				if st.Status != "sent" && st.Status != "delivered" && st.Status != "read" && st.Status != "failed" {
					continue
				}
				code := 0
				for _, problem := range st.Errors {
					if code == 0 || problem.Code == paymentProblem {
						code = problem.Code
					}
				}
				if _, e = tx.Exec(ctx, `INSERT INTO delivery_events(provider_id,state,phone_id,error_code) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING`, st.ID, st.Status, v.Metadata.Phone, code); e != nil {
					return e
				}
				if e = s.correlateDelivery(ctx, tx, workspace, v.Metadata.Phone, st.ID, st.Opaque, st.Recipient); e != nil {
					return e
				}
				if e = applyDelivery(ctx, tx, workspace, st.ID); e != nil {
					return e
				}
				if e = s.updatePaymentAlert(ctx, tx, workspace, st.ID); e != nil {
					return e
				}
				if e = s.audit(ctx, tx, workspace, "", "", "delivery updated"); e != nil {
					return e
				}
			}
		}
	}
	if _, e = tx.Exec(ctx, `UPDATE webhook_events SET processed_at=now() WHERE id=$1`, id); e != nil {
		return e
	}
	return tx.Commit(ctx)
}
func applyDelivery(ctx context.Context, tx pgx.Tx, workspace, id string) error {
	// Every writer takes the conversation lock before a message lock. This also
	// serializes status callbacks with agent replies and inbound bot processing.
	var conversation string
	err := tx.QueryRow(ctx, `SELECT c.id FROM conversations c JOIN messages m ON m.workspace_id=c.workspace_id AND m.conversation_id=c.id WHERE m.workspace_id=$1 AND m.provider_id=$2 FOR UPDATE OF c`, workspace, id).Scan(&conversation)
	if err == pgx.ErrNoRows {
		return nil
	}
	if err != nil {
		return err
	}
	var code int
	if err = tx.QueryRow(ctx, `SELECT coalesce(max(d.error_code),0) FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state='failed'`, workspace, id).Scan(&code); err != nil {
		return err
	}
	_, e := tx.Exec(ctx, `UPDATE messages SET state=CASE WHEN EXISTS(SELECT 1 FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state='read') THEN 'read' WHEN EXISTS(SELECT 1 FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state='delivered') THEN 'delivered' WHEN EXISTS(SELECT 1 FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state='failed') THEN 'failed' ELSE CASE WHEN state='confirmed' THEN 'confirmed' ELSE 'sent' END END,failure=CASE WHEN EXISTS(SELECT 1 FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state IN ('sent','delivered','read')) THEN '' WHEN EXISTS(SELECT 1 FROM delivery_events d JOIN connections c ON c.phone_id=d.phone_id WHERE c.workspace_id=$1 AND d.provider_id=$2 AND d.state='failed') THEN $3 ELSE failure END WHERE workspace_id=$1 AND provider_id=$2`, workspace, id, failureReason(code, "Meta reported a failed delivery"))
	return e
}
func (s *Server) fakeInbound(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		ID      string `json:"id"`
		Phone   string `json:"phone"`
		Name    string `json:"name"`
		Body    string `json:"body"`
		MediaID string `json:"media_id"`
		// File is a small file of any kind; uploads only take what teams can send.
		File *struct {
			Kind     string `json:"kind"`
			MIME     string `json:"mime_type"`
			FileName string `json:"filename"`
			Voice    bool   `json:"voice"`
			Data     []byte `json:"data"`
		} `json:"file"`
		// Message adds parts as Meta sends them: type, location, contacts, context.
		Message map[string]any `json:"message"`
	}
	if !decode(w, r, &in) {
		return
	}
	if len(in.ID) < 8 || len(in.ID) > 100 || !digits(in.Phone) || len(in.Body) < 1 || len(in.Body) > 4096 || len(in.Name) > 120 {
		problem(w, 400, "Provide id, numeric phone, name and text")
		return
	}
	var phone string
	e := s.Pool.QueryRow(r.Context(), `SELECT phone_id FROM connections WHERE workspace_id=$1 AND mode='fake' AND status='connected'`, a.Workspace).Scan(&phone)
	if e != nil {
		problem(w, 409, "Connect simulated WhatsApp first")
		return
	}
	message := map[string]any{"id": "fake." + a.Workspace + "." + in.ID, "from": in.Phone, "type": "text", "timestamp": strconv.FormatInt(time.Now().Unix(), 10), "text": map[string]string{"body": in.Body}}
	for _, part := range []string{"type", "location", "contacts", "context"} {
		if value, ok := in.Message[part]; ok {
			message[part] = value
		}
	}
	if in.File != nil {
		if !slices.Contains([]string{"image", "document", "audio", "video", "sticker"}, in.File.Kind) {
			problem(w, 400, "Invalid simulated file")
			return
		}
		var id string
		if fail(w, s.Pool.QueryRow(r.Context(), `INSERT INTO media(workspace_id,content_type,data,uploaded_by) VALUES($1,$2,$3,$4) RETURNING id`, a.Workspace, in.File.MIME, in.File.Data, a.ID).Scan(&id)) {
			return
		}
		message["type"], message[in.File.Kind] = in.File.Kind, mediaSource{ID: id, MIME: in.File.MIME, Caption: in.Body, FileName: in.File.FileName, Voice: in.File.Voice}
	}
	if in.MediaID != "" {
		if !uuid(in.MediaID) {
			problem(w, 400, "Invalid simulated attachment")
			return
		}
		var ct string
		if e = s.Pool.QueryRow(r.Context(), `SELECT content_type FROM media WHERE workspace_id=$1 AND id=$2`, a.Workspace, in.MediaID).Scan(&ct); e != nil {
			problem(w, 400, "Simulated attachment not found")
			return
		}
		kind := mediaKind(ct)
		message["type"], message[kind] = kind, mediaSource{ID: in.MediaID, MIME: ct, Caption: in.Body}
	}
	v := map[string]any{"metadata": map[string]string{"phone_number_id": phone}, "contacts": []any{map[string]any{"profile": map[string]string{"name": in.Name}}}, "messages": []any{message}}
	if fail(w, s.ingest(r.Context(), envelop(v))) {
		return
	}
	w.WriteHeader(202)
}
func envelop(v any) []byte {
	b, _ := json.Marshal(map[string]any{"object": "whatsapp_business_account", "entry": []any{map[string]any{"changes": []any{map[string]any{"value": v}}}}})
	return b
}

type providerError struct{ status, code int }
type sendPolicyError string

func (e sendPolicyError) Error() string { return string(e) }

func (e providerError) Error() string { return fmt.Sprintf("Meta returned HTTP %d", e.status) }
func (e providerError) permissions() bool {
	return e.status == 401 || e.status == 403 || e.code == 10 || e.code == 190 || e.code >= 200 && e.code <= 299
}
func (s *Server) graph(ctx context.Context, method, path, token string, body []byte, ct string, out any) error {
	headers := map[string]string{}
	if token != "" {
		headers["Authorization"] = "Bearer " + token
	}
	if ct != "" {
		headers["Content-Type"] = ct
	}
	return s.graphRequest(ctx, method, path, headers, body, out)
}
func (s *Server) graphRequest(ctx context.Context, method, path string, headers map[string]string, body []byte, out any) error {
	if s.Local {
		return sendPolicyError("Meta requests are disabled in local simulation mode")
	}
	if !graphVersion.MatchString(s.GraphVersion) {
		return errors.New("META_GRAPH_VERSION required")
	}
	req, e := http.NewRequestWithContext(ctx, method, "https://graph.facebook.com/"+s.GraphVersion+"/"+path, bytes.NewReader(body))
	if e != nil {
		return e
	}
	for name, value := range headers {
		// Set directly: Meta's upload headers are case sensitive in places.
		req.Header.Set(name, value)
	}
	client := s.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 20 * time.Second}
	}
	bounded := *client
	bounded.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	res, e := bounded.Do(req)
	if e != nil {
		return e
	}
	defer res.Body.Close()
	if res.StatusCode >= 300 {
		var detail struct{ Error struct{ Code int } }
		_ = json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&detail)
		return providerError{status: res.StatusCode, code: detail.Error.Code}
	}
	return json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(out)
}
func (w *sendWorker) Work(ctx context.Context, j *river.Job[SendArgs]) error {
	s := w.s
	var body, phoneID, recipient, mode, status, conversation, state string
	var secret []byte
	var mediaID *string
	var template, language, version, waba, queuedMode, queuedPhone string
	var valuesJSON, extraJSON []byte
	var last *time.Time
	e := s.Pool.QueryRow(ctx, `SELECT m.body,m.media_id,m.state,m.conversation_id,c.phone_id,c.mode,c.secret,c.status,p.phone,m.template_name,m.template_language,cv.last_inbound,m.template_values,c.waba_id,m.template_version,m.connection_mode,m.connection_phone_id,m.template_extra FROM messages m JOIN conversations cv ON cv.workspace_id=m.workspace_id AND cv.id=m.conversation_id JOIN contacts p ON p.workspace_id=cv.workspace_id AND p.id=cv.contact_id JOIN connections c ON c.workspace_id=m.workspace_id WHERE m.workspace_id=$1 AND m.id=$2`, j.Args.Workspace, j.Args.Message).Scan(&body, &mediaID, &state, &conversation, &phoneID, &mode, &secret, &status, &recipient, &template, &language, &last, &valuesJSON, &waba, &version, &queuedMode, &queuedPhone, &extraJSON)
	if e != nil {
		return e
	}
	if state == "sending" {
		return s.uncertainSend(ctx, j.Args, conversation)
	}
	if state != "queued" && state != "retrying" {
		return nil
	}
	var preceding bool
	if e = s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM messages prior JOIN messages current ON current.workspace_id=prior.workspace_id AND current.conversation_id=prior.conversation_id WHERE current.workspace_id=$1 AND current.id=$2 AND prior.position<current.position AND prior.direction='outbound' AND prior.state IN ('queued','retrying','sending','uncertain'))`, j.Args.Workspace, j.Args.Message).Scan(&preceding); e != nil {
		return e
	}
	if preceding {
		return river.JobSnooze(time.Second)
	}
	var providerID string
	var values []string
	var extra map[string]string
	var definition Template
	if template != "" {
		if status != "connected" || (queuedMode != "" && queuedMode != mode) || (queuedPhone != "" && queuedPhone != phoneID) {
			e = templateChanged
		} else {
			account := templateAccount{Mode: mode, WABA: waba, Phone: phoneID, Secret: secret}
			definition, values, extra, e = s.validateQueuedTemplate(ctx, j.Args.Workspace, account, template, language, version, body, valuesJSON, extraJSON)
			if _, file := templateMedia[definition.HeaderFormat]; e == nil && file != (mediaID != nil) {
				e = templateChanged
			}
		}
	}
	if e != nil {
		// Preserve validation errors for the common terminal/retry path below.
	} else if status != "connected" || (template == "" && (last == nil || time.Since(*last) > 24*time.Hour)) {
		e = providerError{status: 409}
	} else if mode == "fake" && s.Local {
		if strings.Contains(body, "[uncertain]") {
			var started bool
			started, e = s.beginSend(ctx, j.Args, conversation, phoneID, waba, secret)
			if e == nil && !started {
				return nil
			}
			if e == nil {
				e = uncertainSendError{}
			}
		} else if strings.Contains(body, "[payment]") {
			e = providerError{status: 400, code: paymentProblem}
		} else if refused, ok := simulateFailure(body); ok {
			e = refused
		} else if strings.Contains(body, "[retry]") && j.Attempt == 1 {
			e = providerError{status: 503}
		} else {
			if template != "" {
				var started bool
				started, e = s.beginSend(ctx, j.Args, conversation, phoneID, waba, secret)
				if e == nil && !started {
					return nil
				}
			}
			providerID = "fake.out." + j.Args.Message
		}
	} else if mode == "live" {
		var token []byte
		token, e = s.unseal(secret)
		if e == nil {
			payload := map[string]any{"messaging_product": "whatsapp", "to": recipient, "type": "text", "text": map[string]string{"body": body}}
			if template != "" {
				payload = map[string]any{"messaging_product": "whatsapp", "to": recipient, "type": "template", "template": definition.payload(values, extra)}
			}
			if mediaID != nil {
				var ct string
				var data []byte
				e = s.Pool.QueryRow(ctx, `SELECT content_type,data FROM media WHERE workspace_id=$1 AND id=$2`, j.Args.Workspace, *mediaID).Scan(&ct, &data)
				var uploaded string
				if e == nil {
					uploaded, e = s.uploadPhoneMedia(ctx, phoneID, string(token), ct, data)
				}
				if e == nil && template != "" {
					definition.headerMedia = uploaded
					payload["template"] = definition.payload(values, extra)
				} else if e == nil {
					kind := mediaKind(ct)
					payload = map[string]any{"messaging_product": "whatsapp", "to": recipient, "type": kind, kind: map[string]string{"id": uploaded, "caption": body}}
				}
			}
			if e == nil {
				payload["biz_opaque_callback_data"] = "support:" + j.Args.Message
				version, _ := strconv.Atoi(strings.TrimSuffix(strings.TrimPrefix(s.GraphVersion, "v"), ".0"))
				if version >= 27 && waba != "" {
					payload["messaging_account_id"] = waba
				}
				b, _ := json.Marshal(payload)
				var sent struct {
					Messages []struct {
						ID string `json:"id"`
					} `json:"messages"`
				}
				var started bool
				started, e = s.beginSend(ctx, j.Args, conversation, phoneID, waba, secret)
				if e == nil && !started {
					return nil
				}
				if e == nil {
					e = s.graph(ctx, "POST", phoneID+"/messages", string(token), b, "application/json", &sent)
					if e != nil {
						var pe providerError
						if !errors.As(e, &pe) || pe.status < 400 || pe.status >= 500 {
							e = uncertainSendError{}
						}
					}
				}
				if e == nil {
					if len(sent.Messages) != 1 || sent.Messages[0].ID == "" || len(sent.Messages[0].ID) > 300 {
						e = uncertainSendError{}
					} else {
						providerID = sent.Messages[0].ID
					}
				}
			}
		}
	} else {
		e = providerError{status: 400}
	}
	if e != nil {
		var unknown uncertainSendError
		if errors.As(e, &unknown) {
			return s.uncertainSend(ctx, j.Args, conversation)
		}
		permanent, unpaid := false, false
		var policy sendPolicyError
		if errors.As(e, &policy) {
			permanent = true
		}
		var pe providerError
		if errors.As(e, &pe) {
			permanent = pe.status < 500 && pe.status != 429
			if unpaid = pe.code == paymentProblem; unpaid {
				permanent, e = true, sendPolicyError(paymentFailure)
			}
			if mode == "live" && (pe.code == 190 || pe.status == 401) {
				// A delayed rejection must never invalidate a replacement token.
				if _, err := s.Pool.Exec(ctx, `UPDATE connections SET status='disconnected',secret=''
					WHERE workspace_id=$1 AND mode='live' AND phone_id=$2 AND secret=$3`, j.Args.Workspace, phoneID, secret); err != nil {
					slog.Error("could not clear a rejected WhatsApp credential", "error", err)
				}
				e = sendPolicyError("Meta rejected the connection credentials. Ask a workspace admin to reconnect WhatsApp.")
			}
		}
		next := "retrying"
		if permanent || j.Attempt >= 4 {
			next = "failed"
		}
		reason := e.Error()
		// Credential and payment problems already have their own text in e.
		if next == "failed" && errors.As(e, &pe) {
			reason = failureReason(pe.code, reason)
		}
		tx, dbErr := s.Pool.Begin(ctx)
		if dbErr != nil {
			return dbErr
		}
		defer tx.Rollback(ctx)
		if _, dbErr = tx.Exec(ctx, `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, j.Args.Workspace, conversation); dbErr != nil {
			return dbErr
		}
		tag, dbErr := tx.Exec(ctx, `UPDATE messages SET state=$3,failure=$4 WHERE workspace_id=$1 AND id=$2 AND state IN ('queued','retrying','sending') AND provider_id IS NULL`, j.Args.Workspace, j.Args.Message, next, reason)
		if dbErr != nil {
			return dbErr
		}
		if tag.RowsAffected() == 0 {
			return tx.Commit(ctx)
		}
		if dbErr = s.audit(ctx, tx, j.Args.Workspace, conversation, "", "message "+next); dbErr != nil {
			return dbErr
		}
		if unpaid {
			if dbErr = s.openPaymentAlert(ctx, tx, j.Args.Workspace, j.Args.Message); dbErr != nil {
				return dbErr
			}
		}
		if dbErr = tx.Commit(ctx); dbErr != nil {
			return dbErr
		}
		if next == "failed" {
			return nil
		}
		return e
	}
	tx, e := s.Pool.Begin(ctx)
	if e != nil {
		return e
	}
	defer tx.Rollback(ctx)
	if _, e = tx.Exec(ctx, `SELECT id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, j.Args.Workspace, conversation); e != nil {
		return e
	}
	if _, e = tx.Exec(ctx, `UPDATE messages SET state=CASE WHEN state IN ('read','delivered','confirmed') THEN state ELSE 'sent' END,provider_id=$3,failure='',connection_mode=$4,connection_phone_id=$5 WHERE workspace_id=$1 AND id=$2 AND (provider_id IS NULL OR provider_id=$3)`, j.Args.Workspace, j.Args.Message, providerID, mode, phoneID); e != nil {
		return e
	}
	if e = applyDelivery(ctx, tx, j.Args.Workspace, providerID); e != nil {
		return e
	}
	// Meta's report can arrive before its answer to the send.
	if e = s.updatePaymentAlert(ctx, tx, j.Args.Workspace, providerID); e != nil {
		return e
	}
	if e = s.audit(ctx, tx, j.Args.Workspace, conversation, "", "message sent"); e != nil {
		return e
	}
	if mode == "fake" {
		if e = s.ingestTx(ctx, tx, envelop(map[string]any{"metadata": map[string]string{"phone_number_id": phoneID}, "statuses": []any{map[string]string{"id": providerID, "status": "read"}, map[string]string{"id": providerID, "status": "delivered"}, map[string]string{"id": providerID, "status": "sent"}}})); e != nil {
			return e
		}
	}
	return tx.Commit(ctx)
}
