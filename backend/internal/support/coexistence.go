package support

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/riverqueue/river"
)

type coexistenceSyncArgs struct {
	Workspace string
	Attempt   string
	Type      string
	Deadline  time.Time
}

func (coexistenceSyncArgs) Kind() string { return "support_coexistence_sync" }

type coexistenceSyncWorker struct {
	river.WorkerDefaults[coexistenceSyncArgs]
	s *Server
}

func (w *coexistenceSyncWorker) Work(ctx context.Context, job *river.Job[coexistenceSyncArgs]) error {
	args := job.Args
	if time.Now().After(args.Deadline) {
		return w.failSync(ctx, args, "Meta's initial synchronization window expired")
	}
	var phone string
	var secret []byte
	err := w.s.Pool.QueryRow(ctx, `SELECT phone_id,secret FROM connections
		WHERE workspace_id=$1 AND coexistence_attempt_id=$2 AND mode='live'
			AND account_type='coexistence' AND status='connected'`, args.Workspace, args.Attempt).Scan(&phone, &secret)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	token, err := w.s.unseal(secret)
	if err != nil {
		return river.JobCancel(err)
	}
	request, _ := json.Marshal(map[string]string{"messaging_product": "whatsapp", "sync_type": args.Type})
	var result struct {
		RequestID string `json:"request_id"`
	}
	err = w.s.graph(ctx, "POST", phone+"/smb_app_data", string(token), request, "application/json", &result)
	if err != nil {
		var provider providerError
		if errors.As(err, &provider) && provider.status == 429 && job.Attempt < job.MaxAttempts {
			return err
		}
		// Meta permits one initial request for each sync type. An ambiguous
		// failure could mean it was accepted, so avoid sending it again.
		return w.failSync(ctx, args, "Meta did not confirm the synchronization request")
	}
	if result.RequestID == "" {
		return w.failSync(ctx, args, "Meta did not return a synchronization request ID")
	}
	return nil
}

func (w *coexistenceSyncWorker) failSync(ctx context.Context, args coexistenceSyncArgs, detail string) error {
	if args.Type == "history" {
		_, err := w.s.Pool.Exec(ctx, `UPDATE connections SET coexistence_history='failed'
			WHERE workspace_id=$1 AND coexistence_attempt_id=$2 AND coexistence_history='pending'`, args.Workspace, args.Attempt)
		if err != nil {
			return river.JobCancel(err)
		}
	}
	return river.JobCancel(errors.New(detail))
}

type coexistenceMessage struct {
	ID        string `json:"id"`
	From      string `json:"from"`
	To        string `json:"to"`
	Type      string `json:"type"`
	Timestamp string `json:"timestamp"`
	Text      struct {
		Body string `json:"body"`
	} `json:"text"`
}

type coexistenceHistory struct {
	Metadata struct {
		Progress int `json:"progress"`
	} `json:"metadata"`
	Threads []struct {
		ID       string               `json:"id"`
		Messages []coexistenceMessage `json:"messages"`
	} `json:"threads"`
	Errors []struct {
		Code int `json:"code"`
	} `json:"errors"`
}

type coexistenceContact struct {
	Type    string `json:"type"`
	Action  string `json:"action"`
	Contact struct {
		Phone string `json:"phone_number"`
		Name  string `json:"full_name"`
		First string `json:"first_name"`
	} `json:"contact"`
}

func (s *Server) processCoexistence(ctx context.Context, tx pgx.Tx, workspace, field string, v metaValue) error {
	switch field {
	case "smb_app_state_sync":
		for _, change := range v.StateSync {
			phone := routablePhone(change.Contact.Phone)
			if change.Type != "contact" || change.Action != "add" || phone == "" {
				continue
			}
			name := change.Contact.Name
			if name == "" {
				name = change.Contact.First
			}
			if name == "" || len(name) > 512 {
				continue
			}
			if _, err := tx.Exec(ctx, `INSERT INTO contacts(workspace_id,phone,name) VALUES($1,$2,$3)
				ON CONFLICT(workspace_id,phone) DO UPDATE SET name=excluded.name`, workspace, phone, name); err != nil {
				return err
			}
		}
	case "smb_message_echoes":
		for _, message := range v.Echoes {
			if err := saveCoexistenceMessage(ctx, tx, workspace, v.Metadata.Phone, message.To, "outbound", message, false); err != nil {
				return err
			}
		}
	case "history":
		// History with threads is only emitted by Meta when sharing was allowed.
		for _, chunk := range v.History {
			state := ""
			if chunk.Metadata.Progress == 100 {
				state = "complete"
			}
			for _, problem := range chunk.Errors {
				if problem.Code == 2593109 {
					state = "declined"
				}
			}
			if state != "" {
				if _, err := tx.Exec(ctx, `UPDATE connections SET coexistence_history=$2
					WHERE workspace_id=$1 AND coexistence_history IN ('pending','failed')`, workspace, state); err != nil {
					return err
				}
			}
			if len(chunk.Errors) > 0 {
				continue
			}
			for _, thread := range chunk.Threads {
				phone := routablePhone(thread.ID)
				if phone == "" {
					continue
				}
				business := routablePhone(v.Metadata.DisplayPhone)
				for _, message := range thread.Messages {
					var direction string
					switch sender := routablePhone(message.From); {
					case sender == phone:
						direction = "inbound"
					case business != "" && sender == business:
						direction = "outbound"
					default:
						continue
					}
					if err := saveCoexistenceMessage(ctx, tx, workspace, v.Metadata.Phone, phone, direction, message, true); err != nil {
						return err
					}
				}
			}
		}
	}
	return s.audit(ctx, tx, workspace, "", "", "WhatsApp Business app "+field)
}

func saveCoexistenceMessage(ctx context.Context, tx pgx.Tx, workspace, businessPhone, customerPhone, direction string, message coexistenceMessage, imported bool) error {
	phone := routablePhone(customerPhone)
	unix, timestampErr := strconv.ParseInt(message.Timestamp, 10, 64)
	timestamp := time.Unix(unix, 0)
	if phone == "" || message.ID == "" || len(message.ID) > 300 || timestampErr != nil || unix <= 0 || timestamp.After(time.Now()) {
		return nil
	}
	body := message.Text.Body
	if body == "" {
		body = "[WhatsApp Business app message]"
	}
	if len(body) > 4096 {
		body = body[:4096]
		for !utf8.ValidString(body) {
			body = body[:len(body)-1]
		}
	}
	_, err := tx.Exec(ctx, `WITH contact AS (
		INSERT INTO contacts(workspace_id,phone,name)
		SELECT $1,$2,$2 WHERE NOT EXISTS (SELECT 1 FROM messages WHERE provider_id=$4)
		ON CONFLICT(workspace_id,phone) DO UPDATE SET name=contacts.name RETURNING id
	), chat AS (
		INSERT INTO conversations(workspace_id,contact_id,updated_at)
		SELECT $1,id,$7 FROM contact
		ON CONFLICT(workspace_id,contact_id) DO UPDATE SET updated_at=greatest(conversations.updated_at,excluded.updated_at) RETURNING id
	)
	INSERT INTO messages(workspace_id,conversation_id,direction,provider_id,body,state,created_at,connection_mode,connection_phone_id,imported_history)
	SELECT $1,id,$3,$4,$5,CASE WHEN $3='outbound' THEN 'sent' ELSE 'received' END,$7,'live',$6,$8 FROM chat
	ON CONFLICT(provider_id) DO NOTHING`, workspace, phone, direction, message.ID, body, businessPhone, timestamp, imported)
	return err
}
