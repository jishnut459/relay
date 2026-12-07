package support

import (
	"net/http"
	"strings"
)

type onboardingProgress struct {
	Local                bool   `json:"local"`
	Mode                 string `json:"mode"`
	BusinessSaved        bool   `json:"business_saved"`
	ConnectionPath       string `json:"connection_path"`
	AccountConnected     bool   `json:"account_connected"`
	FirstMessageReceived bool   `json:"first_message_received"`
	FirstReplyDelivered  bool   `json:"first_reply_delivered"`
	ConversationID       string `json:"conversation_id"`
	ReplyState           string `json:"reply_state"`
	BusinessNumber       string `json:"business_number"`
	ContactURL           string `json:"contact_url"`
}

// Only provider-attributed evidence for the current number and environment counts.
// The endpoint is owner/admin-only, so restricted agents cannot discover a thread
// through workspace-wide activation evidence.
func (s *Server) onboarding(w http.ResponseWriter, r *http.Request, a actor) {
	var out onboardingProgress
	out.Local = s.Local
	e := s.Pool.QueryRow(r.Context(), `SELECT
	 coalesce(nullif(trim(w.profile->>'business'),'') IS NOT NULL AND nullif(w.profile->>'timezone','') IS NOT NULL,false),
	 coalesce(CASE WHEN c.status='connected' AND c.mode='live' THEN
	  CASE WHEN c.account_type='coexistence' THEN 'business_app' ELSE 'dedicated' END END,
	  w.profile->>'connection_path',''),coalesce(c.mode,''),
	 coalesce(c.status='connected' AND c.mode=$2,false),coalesce(c.display_phone,''),
	 coalesce(i.conversation_id::text,''),coalesce(reply.state,''),coalesce(delivered.ok,false)
	 FROM workspaces w LEFT JOIN connections c ON c.workspace_id=w.id
	 LEFT JOIN LATERAL (SELECT m.conversation_id,m.position FROM messages m
	 WHERE m.workspace_id=w.id AND m.direction='inbound' AND m.state='received' AND NOT m.imported_history
	 AND m.connection_mode=c.mode AND m.connection_mode=$2 AND m.connection_phone_id=c.phone_id
	 ORDER BY m.position LIMIT 1) i ON true
	 LEFT JOIN LATERAL (SELECT m.state FROM messages m WHERE m.workspace_id=w.id
	 AND m.conversation_id=i.conversation_id AND m.position>i.position AND m.direction='outbound'
	 AND m.report_sender_id IS NOT NULL
	 AND m.connection_mode=c.mode AND m.connection_phone_id=c.phone_id ORDER BY m.position DESC LIMIT 1) reply ON true
	 LEFT JOIN LATERAL (SELECT true AS ok FROM messages m WHERE m.workspace_id=w.id
	 AND m.conversation_id=i.conversation_id AND m.position>i.position AND m.direction='outbound'
	 AND m.report_sender_id IS NOT NULL
	 AND m.connection_mode=c.mode AND m.connection_phone_id=c.phone_id AND m.state IN ('delivered','read') LIMIT 1) delivered ON true
	 WHERE w.id=$1`, a.Workspace, map[bool]string{true: "fake", false: "live"}[s.Local]).Scan(
		&out.BusinessSaved, &out.ConnectionPath, &out.Mode, &out.AccountConnected, &out.BusinessNumber,
		&out.ConversationID, &out.ReplyState, &out.FirstReplyDelivered)
	if fail(w, e) {
		return
	}
	out.FirstMessageReceived = out.ConversationID != ""
	if out.Mode == "live" && out.AccountConnected {
		if phone := routablePhone(out.BusinessNumber); phone != "" {
			out.ContactURL = "https://wa.me/" + phone
		}
	} else {
		out.BusinessNumber = ""
	}
	respond(w, 200, out)
}

func routablePhone(display string) string {
	phone := strings.NewReplacer("+", "", " ", "", "-", "", "(", "", ")", "").Replace(display)
	if !digits(phone) || len(phone) < 7 || len(phone) > 15 || phone[0] == '0' {
		return ""
	}
	return phone
}

func (s *Server) saveOnboarding(w http.ResponseWriter, r *http.Request, a actor) {
	var in struct {
		ConnectionPath string `json:"connection_path"`
	}
	if !decode(w, r, &in) {
		return
	}
	switch in.ConnectionPath {
	case "dedicated", "business_app", "api_provider":
	default:
		problem(w, 400, "Choose a new dedicated number, WhatsApp Business app or another API provider")
		return
	}
	_, e := s.Pool.Exec(r.Context(), `UPDATE workspaces SET profile=jsonb_set(profile,'{connection_path}',to_jsonb($2::text)) WHERE id=$1`, a.Workspace, in.ConnectionPath)
	if !fail(w, e) {
		w.WriteHeader(204)
	}
}
