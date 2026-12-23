package support

import (
	"encoding/json"
	"net/http"
)

// contactInsights sums up one customer's history for whoever can see the chat.
// Visits and resolutions are counted from when reporting began.
func (s *Server) contactInsights(w http.ResponseWriter, r *http.Request, a actor) {
	id := r.PathValue("conversation")
	if !uuid(id) {
		problem(w, 404, "Conversation not found")
		return
	}
	ctx := r.Context()
	var allowed bool
	if fail(w, s.Pool.QueryRow(ctx, `SELECT can_access_conversation($1,$2,$3)`, a.Workspace, a.ID, id).Scan(&allowed)) {
		return
	}
	if !allowed {
		problem(w, 404, "Conversation not found")
		return
	}
	var out json.RawMessage
	if fail(w, s.Pool.QueryRow(ctx, contactInsightsSQL, a.Workspace, id).Scan(&out)) {
		return
	}
	respond(w, 200, out)
}

// A wait starts at a customer message that follows none of theirs, and ends at
// the next reply. Imported history is left out of the reply time.
const contactInsightsSQL = `
WITH thread AS (
 SELECT position,direction,created_at,lag(direction) OVER (ORDER BY position) AS previous
 FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND direction<>'note' AND state<>'failed' AND NOT imported_history
), waits AS (
 SELECT greatest(0,extract(epoch FROM reply.created_at-t.created_at)) AS seconds
 FROM thread t
 JOIN LATERAL (SELECT created_at FROM thread o WHERE o.direction='outbound' AND o.position>t.position ORDER BY o.position LIMIT 1) reply ON true
 WHERE t.direction='inbound' AND t.previous IS DISTINCT FROM 'inbound'
), events AS (
 SELECT id,kind,agent_id,happened_at FROM agent_report_events WHERE workspace_id=$1 AND conversation_id=$2
)
SELECT jsonb_build_object(
 'since',(SELECT min(created_at) FROM messages WHERE workspace_id=$1 AND conversation_id=$2 AND direction<>'note'),
 'times',greatest(1,(SELECT count(*) FROM events WHERE kind='opened')),
 'resolved',(SELECT count(*) FROM events WHERE kind='closed'),
 'reply_seconds',(SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) FROM waits),
 'last_helped',(SELECT jsonb_build_object('name',coalesce(nullif(m.name,''),u.email,'Former teammate'),'at',e.happened_at)
   FROM events e LEFT JOIN users u ON u.id=e.agent_id
   LEFT JOIN workspace_members m ON m.workspace_id=$1 AND m.user_id=e.agent_id
   WHERE e.kind='reply' ORDER BY e.id DESC LIMIT 1))
`
