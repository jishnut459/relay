package support

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jishnut459/whatsapp-saas/backend/internal/api"
)

func (s *Server) list(w http.ResponseWriter, r *http.Request, q string, args ...any) {
	rows, e := s.Pool.Query(r.Context(), q, args...)
	if fail(w, e) {
		return
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var b json.RawMessage
		if fail(w, rows.Scan(&b)) {
			return
		}
		out = append(out, b)
	}
	if !fail(w, rows.Err()) {
		respond(w, 200, out)
	}
}
func page(r *http.Request) (int, string) {
	n, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	return api.NormalizePageLimit(n), r.URL.Query().Get("before")
}

const conversationJSON = `jsonb_build_object('id',c.id,'number',c.number,'name',p.name,'phone',p.phone,'status',c.status,'team_id',c.team_id,'assigned_to',c.assigned_to,'unread',c.unread,'tags',c.tags,'last_inbound',c.last_inbound,'updated_at',c.updated_at,'last_message_at',lm.created_at,'last_message_direction',lm.direction,'last_message_state',lm.state,'preview',coalesce(lm.body,''))`

// Message position is the same stable arrival order used by the thread timeline.
// Notes, read receipts and other conversation updates cannot move a chat.
const conversationFrom = ` FROM conversations c JOIN contacts p ON p.workspace_id=c.workspace_id AND p.id=c.contact_id LEFT JOIN LATERAL (SELECT position,created_at,body,direction,state FROM messages WHERE workspace_id=c.workspace_id AND conversation_id=c.id AND direction<>'note' ORDER BY position DESC LIMIT 1) lm ON true`

func (s *Server) conversation(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("conversation")
	if !uuid(id) {
		problem(w, 404, "Conversation not found")
		return
	}
	var out json.RawMessage
	err := s.Pool.QueryRow(r.Context(), `SELECT `+conversationJSON+conversationFrom+` WHERE c.workspace_id=$1 AND c.id=$2`, a.Workspace, id).Scan(&out)
	if err == pgx.ErrNoRows {
		problem(w, 404, "Conversation not found")
		return
	}
	if !fail(w, err) {
		respond(w, 200, out)
	}
}
func (s *Server) conversations(w http.ResponseWriter, r *http.Request, a actor) {
	n, b := page(r)
	if b != "" && !uuid(b) {
		problem(w, 400, "Invalid cursor")
		return
	}
	status := r.URL.Query().Get("status")
	assigned := r.URL.Query().Get("assigned")
	if assigned != "" && assigned != "unassigned" && assigned != "me" {
		problem(w, 400, "Invalid assignment filter")
		return
	}
	s.list(w, r, `SELECT `+conversationJSON+conversationFrom+` WHERE c.workspace_id=$1 AND can_access_conversation($1,$4,c.id) AND ($2='' OR c.status=$2) AND ($3='' OR ($3='unassigned' AND c.assigned_to IS NULL) OR ($3='me' AND c.assigned_to=$4::uuid)) AND (NOT $7 OR c.unread>0) AND ($5='' OR (coalesce(lm.position,0),c.id)<(SELECT coalesce((SELECT position FROM messages WHERE workspace_id=$1 AND conversation_id=anchor.id AND direction<>'note' ORDER BY position DESC LIMIT 1),0),anchor.id FROM conversations anchor WHERE workspace_id=$1 AND can_access_conversation($1,$4,anchor.id) AND id=nullif($5,'')::uuid)) ORDER BY coalesce(lm.position,0) DESC,c.id DESC LIMIT $6`, a.Workspace, status, assigned, a.ID, b, n, r.URL.Query().Get("unread") == "true")
}

// inboxCounts are true totals, however many chats the list has loaded. All,
// Open, Unread and Closed count chats under the owner filter. Badge counts the
// unread messages the person may need to act on: their own and unassigned.
type inboxCounts struct {
	All    int `json:"all"`
	Open   int `json:"open"`
	Unread int `json:"unread"`
	Closed int `json:"closed"`
	Badge  int `json:"badge"`
}

const assignmentFilter = `($3='' OR ($3='unassigned' AND c.assigned_to IS NULL) OR ($3='me' AND c.assigned_to=$2::uuid))`

func (s *Server) conversationCounts(w http.ResponseWriter, r *http.Request, a actor) {
	assigned := r.URL.Query().Get("assigned")
	if assigned != "" && assigned != "unassigned" && assigned != "me" {
		problem(w, 400, "Invalid assignment filter")
		return
	}
	var out inboxCounts
	err := s.Pool.QueryRow(r.Context(), `SELECT
		count(*) FILTER (WHERE `+assignmentFilter+`),
		count(*) FILTER (WHERE `+assignmentFilter+` AND c.status='open'),
		count(*) FILTER (WHERE `+assignmentFilter+` AND c.unread>0),
		count(*) FILTER (WHERE `+assignmentFilter+` AND c.status='closed'),
		coalesce(sum(c.unread) FILTER (WHERE c.assigned_to IS NULL OR c.assigned_to=$2::uuid),0)
		FROM conversations c WHERE c.workspace_id=$1 AND can_access_conversation($1,$2,c.id)`,
		a.Workspace, a.ID, assigned).Scan(&out.All, &out.Open, &out.Unread, &out.Closed, &out.Badge)
	if !fail(w, err) {
		respond(w, 200, out)
	}
}

func (s *Server) conversationExists(w http.ResponseWriter, r *http.Request, a actor) bool {
	var exists bool
	id := r.PathValue("conversation")
	if !uuid(id) {
		problem(w, 404, "Conversation not found")
		return false
	}
	e := s.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM conversations WHERE workspace_id=$1 AND id=$2)`, a.Workspace, id).Scan(&exists)
	if fail(w, e) {
		return false
	}
	if !exists {
		problem(w, 404, "Conversation not found")
	}
	return exists
}
func (s *Server) messages(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	n, b := page(r)
	if b != "" && !uuid(b) {
		problem(w, 400, "Invalid cursor")
		return
	}
	s.list(w, r, `SELECT jsonb_build_object('id',id,'position',position,'body',body,'direction',direction,'state',state,'failure',failure,'media_id',media_id,'media_type',(SELECT content_type FROM media WHERE media.workspace_id=messages.workspace_id AND media.id=messages.media_id),'media_size',(SELECT octet_length(data) FROM media WHERE media.workspace_id=messages.workspace_id AND media.id=messages.media_id),'media_state',media_state,'media_failure',media_failure,'client_key',client_key,'created_at',created_at,'simulated_template',connection_mode='fake' AND template_name<>'','template_layout',nullif(template_layout,'{}'),'details',nullif(details,'{}'),'quoted',CASE WHEN reply_to<>'' THEN coalesce((SELECT jsonb_build_object('id',q.id,'direction',q.direction,'body',q.body) FROM messages q WHERE q.provider_id=messages.reply_to AND q.workspace_id=messages.workspace_id AND q.conversation_id=messages.conversation_id),jsonb_build_object('id',null,'direction','','body','')) END) FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND ($3='' OR position<(SELECT position FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND id=nullif($3,'')::uuid)) ORDER BY position DESC LIMIT $4`, a.Workspace, r.PathValue("conversation"), b, n)
}
func (s *Server) updateConversation(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	var in struct {
		AssignedTo *string   `json:"assigned_to"`
		Auto       bool      `json:"auto"`
		Status     string    `json:"status"`
		Tags       *[]string `json:"tags"`
		Read       bool      `json:"read"`
		TeamID     *string   `json:"team_id"`
	}
	if !decode(w, r, &in) {
		return
	}
	if in.Status != "" && in.Status != "open" && in.Status != "closed" {
		problem(w, 400, "Invalid status")
		return
	}
	if in.Tags != nil {
		if len(*in.Tags) > 10 {
			problem(w, 400, "At most 10 tags")
			return
		}
		for _, t := range *in.Tags {
			if len(t) > 40 {
				problem(w, 400, "Tag too long")
				return
			}
		}
	}
	tx, e := s.Pool.Begin(r.Context())
	if fail(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	c := r.PathValue("conversation")
	if !lockInboxMutation(w, r, tx, a) {
		return
	}
	var previousAssignee string
	var team *string
	if fail(w, tx.QueryRow(r.Context(), `SELECT coalesce(assigned_to::text,''),team_id FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, a.Workspace, c).Scan(&previousAssignee, &team)) {
		return
	}
	if _, e = tx.Exec(r.Context(), `SELECT set_config('relay.report_actor',$1,true)`, a.ID); fail(w, e) {
		return
	}
	if in.TeamID != nil {
		if *in.TeamID != "" && !uuid(*in.TeamID) {
			problem(w, 400, "Invalid team")
			return
		}
		var valid bool
		if *in.TeamID != "" {
			if fail(w, tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM teams WHERE workspace_id=$1 AND id=$2)`, a.Workspace, *in.TeamID).Scan(&valid)) {
				return
			}
			if !valid {
				problem(w, 400, "Team must belong to workspace")
				return
			}
		}
		team = in.TeamID
		empty := ""
		if in.AssignedTo == nil {
			in.AssignedTo = &empty
		}
	}
	if in.Auto {
		var id string
		e = tx.QueryRow(r.Context(), `SELECT m.user_id FROM workspace_members m WHERE m.workspace_id=$1 AND m.user_id IS NOT NULL AND member_available(m.workspace_id,m.user_id,now()) AND (m.role IN ('owner','admin') OR EXISTS(SELECT 1 FROM team_members tm JOIN teams t ON t.workspace_id=tm.workspace_id AND t.id=tm.team_id WHERE tm.workspace_id=m.workspace_id AND tm.user_id=m.user_id AND (t.is_default OR t.id=nullif($3,'')::uuid))) ORDER BY (SELECT count(*) FROM conversations c WHERE c.workspace_id=$1 AND c.assigned_to=m.user_id AND c.status='open' AND (NOT $4 OR c.id<>$2)),m.user_id LIMIT 1`, a.Workspace, c, team, in.TeamID != nil).Scan(&id)
		if e != nil {
			problem(w, 409, "No available agents")
			return
		}
		in.AssignedTo = &id
	}
	target := previousAssignee
	if in.AssignedTo != nil {
		if *in.AssignedTo != "" {
			if !uuid(*in.AssignedTo) {
				problem(w, 400, "Invalid agent")
				return
			}
			var ok bool
			e = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workspace_members m WHERE m.workspace_id=$1 AND m.user_id=$2 AND (m.role IN ('owner','admin') OR EXISTS(SELECT 1 FROM team_members tm JOIN teams t ON t.workspace_id=tm.workspace_id AND t.id=tm.team_id WHERE tm.workspace_id=m.workspace_id AND tm.user_id=m.user_id AND (t.is_default OR t.id=nullif($3,'')::uuid))))`, a.Workspace, *in.AssignedTo, team).Scan(&ok)
			if fail(w, e) {
				return
			}
			if !ok {
				problem(w, 400, "Agent must have access to the selected team")
				return
			}
		}
		target = *in.AssignedTo
	}
	_, e = tx.Exec(r.Context(), `UPDATE conversations SET status=coalesce(nullif($3,''),status),tags=coalesce($4,tags),unread=CASE WHEN $5 THEN 0 ELSE unread END,assigned_to=nullif($6,'')::uuid,team_id=nullif($7,'')::uuid,updated_at=now() WHERE workspace_id=$1 AND id=$2`, a.Workspace, c, in.Status, in.Tags, in.Read, target, team)
	if fail(w, e) {
		return
	}
	if in.AssignedTo != nil && previousAssignee != *in.AssignedTo {
		if fail(w, s.auditAssignment(r.Context(), tx, a.Workspace, c, previousAssignee, *in.AssignedTo, a.ID, a.Email, "")) {
			return
		}
	}
	if in.AssignedTo != nil || in.TeamID != nil || in.Status == "closed" {
		if fail(w, cancelRouting(r.Context(), tx, a.Workspace, c)) {
			return
		}
	}
	b, _ := json.Marshal(in)
	if fail(w, s.audit(r.Context(), tx, a.Workspace, c, a.ID, "conversation "+string(b))) || fail(w, tx.Commit(r.Context())) {
		return
	}
	w.WriteHeader(204)
}

func lockInboxMutation(w http.ResponseWriter, r *http.Request, tx pgx.Tx, a actor) bool {
	ctx := r.Context()
	if fail(w, lockWorkspace(ctx, tx, a.Workspace)) {
		return false
	}
	// Routing may have changed the assignee since the initial authorization.
	var allowed bool
	if fail(w, tx.QueryRow(ctx, `SELECT can_access_conversation($1,$2,$3)`,
		a.Workspace, a.ID, r.PathValue("conversation")).Scan(&allowed)) {
		return false
	}
	if !allowed {
		problem(w, 404, "Conversation not found")
	}
	return allowed
}

func (s *Server) auditAssignment(ctx context.Context, tx pgx.Tx, workspace, conversation, from, to, user, actor, reason string) error {
	var fromEmail, toEmail string
	if err := tx.QueryRow(ctx, `SELECT
		coalesce((SELECT email FROM workspace_members WHERE workspace_id=$1 AND user_id=nullif($2,'')::uuid),''),
		coalesce((SELECT email FROM workspace_members WHERE workspace_id=$1 AND user_id=nullif($3,'')::uuid),'')`,
		workspace, from, to).Scan(&fromEmail, &toEmail); err != nil {
		return err
	}
	change := map[string]string{"from": fromEmail, "to": toEmail, "actor": actor}
	if reason != "" {
		change["reason"] = reason
	}
	raw, _ := json.Marshal(change)
	return s.audit(ctx, tx, workspace, conversation, user, "assignment "+string(raw))
}

func (s *Server) enqueueSend(ctx context.Context, tx pgx.Tx, workspace, conversation, message, sender string) error {
	if _, err := s.Jobs.InsertTx(ctx, tx, SendArgs{Workspace: workspace, Message: message}, nil); err != nil {
		return err
	}
	return s.audit(ctx, tx, workspace, conversation, sender, "message queued")
}

func (s *Server) send(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	var in struct {
		Body            string            `json:"body"`
		MediaID         string            `json:"media_id"`
		Note            bool              `json:"note"`
		ClientKey       string            `json:"client_key"`
		Template        string            `json:"template"`
		Language        string            `json:"language"`
		TemplateValues  []string          `json:"template_values"`
		NamedValues     map[string]string `json:"template_named_values"`
		TemplateVersion string            `json:"template_version"`
		ExtraValues     map[string]string `json:"template_extra_values"`
	}
	if !decode(w, r, &in) {
		return
	}
	if len(in.Body) > 4096 || len(in.ClientKey) < 8 || len(in.ClientKey) > 100 || (strings.TrimSpace(in.Body) == "" && in.MediaID == "" && in.Template == "") {
		problem(w, 400, "Message content and unique client_key required")
		return
	}
	if in.MediaID != "" && !uuid(in.MediaID) {
		problem(w, 400, "Invalid media")
		return
	}
	if in.MediaID != "" {
		var allowed bool
		err := s.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM media WHERE workspace_id=$1 AND id=$2 AND (uploaded_by=$3 OR EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$3 AND role IN ('owner','admin')) OR EXISTS(SELECT 1 FROM quick_replies WHERE workspace_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM whatsapp_template_drafts WHERE workspace_id=$1 AND definition->>'header_media_id'=$2::uuid::text) OR EXISTS(SELECT 1 FROM messages WHERE workspace_id=$1 AND media_id=$2 AND can_access_conversation($1,$3,conversation_id))))`, a.Workspace, in.MediaID, a.ID).Scan(&allowed)
		if fail(w, err) {
			return
		}
		if !allowed {
			problem(w, 400, "Attachment is not accessible")
			return
		}
		if in.Template == "" {
			video, err := mediaFits(r.Context(), s.Pool, a.Workspace, in.MediaID, "VIDEO")
			if fail(w, err) {
				return
			}
			if video {
				problem(w, 400, "Video can only be sent as a template header")
				return
			}
		}
	}
	var priorID, priorConversation string
	replayErr := s.Pool.QueryRow(r.Context(), `SELECT id,conversation_id FROM messages WHERE workspace_id=$1 AND client_key=$2`, a.Workspace, in.ClientKey).Scan(&priorID, &priorConversation)
	if replayErr == nil {
		if priorConversation != r.PathValue("conversation") {
			problem(w, 409, "Idempotency key already used")
			return
		}
		respond(w, 200, map[string]string{"id": priorID})
		return
	}
	if replayErr != pgx.ErrNoRows && fail(w, replayErr) {
		return
	}
	if len(in.TemplateValues)+len(in.NamedValues) > maxTemplateValues || (in.Template == "" && (len(in.TemplateValues)+len(in.NamedValues) > 0 || in.TemplateVersion != "")) {
		problem(w, 400, "Template values require a selected template")
		return
	}
	if len(in.ExtraValues) > 11 || (in.Template == "" && len(in.ExtraValues) > 0) {
		problem(w, 400, "Header and button values require a selected template")
		return
	}
	extraJSON, layout := []byte("{}"), []byte("{}")
	if len(in.ExtraValues) > 0 {
		extraJSON, _ = json.Marshal(in.ExtraValues)
	}
	var account templateAccount
	var version string
	var savedValues any = in.TemplateValues
	if in.TemplateValues == nil {
		savedValues = []string{}
	}
	if in.Template != "" {
		if in.Note {
			problem(w, 400, "Templates cannot include notes or attachments")
			return
		}
		var err error
		account, err = readTemplateAccount(r.Context(), s.Pool, a.Workspace, false)
		if errors.Is(err, templateConnection) {
			problem(w, 409, "Connect WhatsApp before replying")
			return
		}
		if fail(w, err) {
			return
		}
		templates, err := s.approvedTemplates(r.Context(), a.Workspace, account)
		if err != nil {
			problem(w, 503, templateCatalogError(err))
			return
		}
		for _, t := range templates {
			if t.Name == in.Template && t.Language == in.Language {
				if (in.TemplateVersion != "" || t.Format == named) && t.Version != in.TemplateVersion {
					problem(w, 409, templateChanged.Error())
					return
				}
				values, err := t.orderedValues(in.TemplateValues, in.NamedValues)
				if err == nil {
					var sent sentTemplate
					if sent, err = t.fill(values, in.ExtraValues); err == nil {
						in.Body = sent.text()
						layout, err = json.Marshal(sent)
					}
				}
				if err != nil {
					problem(w, 400, err.Error())
					return
				}
				version = t.Version
				_, file := templateMedia[t.HeaderFormat]
				if !file && in.MediaID != "" {
					problem(w, 400, "Templates cannot include notes or attachments")
					return
				}
				if file {
					fits, err := mediaFits(r.Context(), s.Pool, a.Workspace, in.MediaID, t.HeaderFormat)
					if fail(w, err) {
						return
					}
					if !fits {
						problem(w, 400, "Attach the file for this template's header. "+wrongHeaderFile)
						return
					}
				}
				if t.Format == named {
					savedValues = in.NamedValues
				}
				break
			}
		}
		if version == "" {
			problem(w, 409, templateChanged.Error())
			return
		}
	}
	tx, e := s.Pool.Begin(r.Context())
	if fail(w, e) {
		return
	}
	defer tx.Rollback(r.Context())
	if !lockInboxMutation(w, r, tx, a) {
		return
	}
	var last *time.Time
	e = tx.QueryRow(r.Context(), `SELECT last_inbound FROM conversations WHERE workspace_id=$1 AND id=$2 FOR UPDATE`, a.Workspace, r.PathValue("conversation")).Scan(&last)
	if fail(w, e) {
		return
	}
	// A replay must return the accepted record even when its send is uncertain
	// or the service window/template approval changed after the original request.
	var existing, existingConversation string
	e = tx.QueryRow(r.Context(), `SELECT id,conversation_id FROM messages WHERE workspace_id=$1 AND client_key=$2`, a.Workspace, in.ClientKey).Scan(&existing, &existingConversation)
	if e == nil {
		if existingConversation != r.PathValue("conversation") {
			problem(w, 409, "Idempotency key already used")
			return
		}
		respond(w, 200, map[string]string{"id": existing})
		return
	}
	if e != pgx.ErrNoRows && fail(w, e) {
		return
	}
	if !in.Note && (last == nil || time.Since(*last) > 24*time.Hour) && in.Template == "" {
		problem(w, 409, "Customer service window expired; use an approved template")
		return
	}
	if in.MediaID != "" {
		var ok bool
		e = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM media WHERE workspace_id=$1 AND id=$2)`, a.Workspace, in.MediaID).Scan(&ok)
		if fail(w, e) {
			return
		}
		if !ok {
			problem(w, 400, "Media not found")
			return
		}
	}
	if !in.Note {
		var uncertain bool
		if e = tx.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND direction='outbound' AND state='uncertain')`, a.Workspace, r.PathValue("conversation")).Scan(&uncertain); fail(w, e) {
			return
		}
		if uncertain {
			problem(w, 409, "Resolve the earlier uncertain delivery before sending another reply")
			return
		}
		current, err := readTemplateAccount(r.Context(), tx, a.Workspace, true)
		if errors.Is(err, templateConnection) {
			problem(w, 409, "Connect WhatsApp before replying")
			return
		}
		if fail(w, err) {
			return
		}
		if version != "" && !sameTemplateAccount(account, current) {
			problem(w, 409, templateChanged.Error())
			return
		}
	}
	direction, state := "outbound", "queued"
	if in.Note {
		direction, state = "note", "private"
	}
	var media any
	if in.MediaID != "" {
		media = in.MediaID
	}
	var id string
	valuesJSON, _ := json.Marshal(savedValues)
	e = tx.QueryRow(r.Context(), `INSERT INTO messages(workspace_id,conversation_id,direction,body,media_id,client_key,state,template_name,template_language,template_values,connection_mode,connection_phone_id,report_sender_id,template_version,template_extra,template_layout) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce((SELECT mode FROM connections WHERE workspace_id=$1),''),coalesce((SELECT phone_id FROM connections WHERE workspace_id=$1),''),CASE WHEN $3='outbound' THEN $11::uuid END,$12,$13,$14) ON CONFLICT(workspace_id,client_key) DO NOTHING RETURNING id`, a.Workspace, r.PathValue("conversation"), direction, in.Body, media, in.ClientKey, state, in.Template, in.Language, valuesJSON, a.ID, version, extraJSON, layout).Scan(&id)
	if e == pgx.ErrNoRows {
		var conv string
		e = tx.QueryRow(r.Context(), `SELECT id,conversation_id FROM messages WHERE workspace_id=$1 AND client_key=$2`, a.Workspace, in.ClientKey).Scan(&id, &conv)
		if fail(w, e) {
			return
		}
		if conv != r.PathValue("conversation") {
			problem(w, 409, "Idempotency key already used")
			return
		}
		respond(w, 200, map[string]string{"id": id})
		return
	}
	if fail(w, e) {
		return
	}
	if !in.Note {
		if fail(w, cancelRouting(r.Context(), tx, a.Workspace, r.PathValue("conversation"))) ||
			fail(w, s.enqueueSend(r.Context(), tx, a.Workspace, r.PathValue("conversation"), id, a.ID)) {
			return
		}
	} else if fail(w, s.audit(r.Context(), tx, a.Workspace, r.PathValue("conversation"), a.ID, "message queued")) {
		return
	}
	if fail(w, tx.Commit(r.Context())) {
		return
	}
	respond(w, 201, map[string]string{"id": id})
}
func (s *Server) history(w http.ResponseWriter, r *http.Request, a actor) {
	if !s.conversationExists(w, r, a) {
		return
	}
	activity := r.URL.Query().Get("activity")
	if activity != "" && activity != "true" && activity != "false" {
		problem(w, 400, "Invalid activity filter")
		return
	}
	s.list(w, r, `SELECT jsonb_build_object('id',id,'action',action,'user_id',user_id,'created_at',created_at) FROM audit WHERE workspace_id=$1 AND conversation_id=$2 AND (NOT $3 OR action LIKE 'assignment %' OR action ~ '^conversation .*"status":"(open|closed)"') ORDER BY id DESC LIMIT 100`, a.Workspace, r.PathValue("conversation"), activity == "true")
}
func (s *Server) upload(w http.ResponseWriter, r *http.Request, a actor) {
	const limit, videoLimit = 5 << 20, 16 << 20
	const tooLarge = "Upload must be 1 byte–5 MiB, or 16 MiB for MP4 video"
	r.Body = http.MaxBytesReader(w, r.Body, videoLimit)
	data, e := io.ReadAll(r.Body)
	if e != nil || len(data) == 0 {
		problem(w, 400, tooLarge)
		return
	}
	ct := http.DetectContentType(data)
	if ct != "image/png" && ct != "image/jpeg" && ct != "application/pdf" && ct != "video/mp4" {
		problem(w, 415, "Upload PNG, JPEG, PDF or MP4")
		return
	}
	if ct != "video/mp4" && len(data) > limit {
		problem(w, 400, tooLarge)
		return
	}
	var id string
	if fail(w, s.Pool.QueryRow(r.Context(), `INSERT INTO media(workspace_id,content_type,data,uploaded_by) VALUES($1,$2,$3,$4) RETURNING id`, a.Workspace, ct, data, a.ID).Scan(&id)) {
		return
	}
	respond(w, 201, map[string]string{"id": id, "content_type": ct})
}
func (s *Server) media(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("media")
	if !uuid(id) {
		problem(w, 404, "Media not found")
		return
	}
	var ct, name string
	var data []byte
	if e := s.Pool.QueryRow(r.Context(), `SELECT content_type,data,coalesce((SELECT details->>'file_name' FROM messages WHERE workspace_id=$1 AND media_id=$2 AND details ? 'file_name' LIMIT 1),'') FROM media WHERE workspace_id=$1 AND id=$2 AND (uploaded_by=$3 OR EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$3 AND role IN ('owner','admin')) OR EXISTS(SELECT 1 FROM quick_replies WHERE workspace_id=$1 AND media_id=$2) OR EXISTS(SELECT 1 FROM whatsapp_template_drafts WHERE workspace_id=$1 AND definition->>'header_media_id'=$2::uuid::text) OR EXISTS(SELECT 1 FROM messages WHERE workspace_id=$1 AND media_id=$2 AND can_access_conversation($1,$3,conversation_id)))`, a.Workspace, id, a.ID).Scan(&ct, &data, &name); e != nil {
		problem(w, 404, "Media not found")
		return
	}
	w.Header().Set("Content-Type", ct)
	if name == "" {
		name = "attachment"
		if endings := attachmentTypes[ct]; endings != nil {
			name += endings[0]
		}
	}
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": name}))
	// Players seek by asking for parts of the file.
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}
func (s *Server) events(w http.ResponseWriter, r *http.Request, a actor) {
	f, ok := w.(http.Flusher)
	if !ok {
		problem(w, 500, "Streaming unavailable")
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("X-Accel-Buffering", "no")
	ticker := time.NewTicker(time.Second)
	defer ticker.Stop()
	var last int64 = -1
	for {
		u, e := s.Auth.Current(r)
		if e != nil || u.ID != a.ID {
			return
		}
		var member bool
		if e = s.Pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM workspace_members WHERE workspace_id=$1 AND user_id=$2)`, a.Workspace, a.ID).Scan(&member); e != nil || !member {
			return
		}
		var rev int64
		// Sequence IDs are allocated before commit. COUNT observes every committed
		// append even when a lower sequence ID commits after a higher one.
		if s.Pool.QueryRow(r.Context(), `SELECT count(*) FROM audit WHERE workspace_id=$1`, a.Workspace).Scan(&rev) != nil {
			return
		}
		if rev != last {
			_, e = fmt.Fprintf(w, "id: %d\ndata: {\"revision\":%d}\n\n", rev, rev)
			last = rev
		} else {
			_, e = fmt.Fprint(w, ": heartbeat\n\n")
		}
		if e != nil {
			return
		}
		f.Flush()
		select {
		case <-r.Context().Done():
			return
		case <-ticker.C:
		}
	}
}
