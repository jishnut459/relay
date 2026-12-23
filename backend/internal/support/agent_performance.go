package support

import (
	"context"
	"encoding/json"
	"net/http"
	"time"
)

const reportDate = "2006-01-02"

func agentReportWindow(now time.Time, location *time.Location, from, through string) (time.Time, time.Time, error) {
	if from == "" && through == "" {
		today := now.In(location).Format(reportDate)
		start, _ := time.ParseInLocation(reportDate, today, location)
		return start.AddDate(0, 0, -6), start.AddDate(0, 0, 1), nil
	}
	start, err := time.ParseInLocation(reportDate, from, location)
	if err != nil {
		return time.Time{}, time.Time{}, err
	}
	last, err := time.ParseInLocation(reportDate, through, location)
	return start, last.AddDate(0, 0, 1), err
}

func (s *Server) agentPerformance(w http.ResponseWriter, r *http.Request, a actor) {
	ctx := r.Context()
	var zone string
	if fail(w, s.Pool.QueryRow(ctx, `SELECT coalesce(nullif(profile->>'timezone',''),'UTC') FROM workspaces WHERE id=$1`, a.Workspace).Scan(&zone)) {
		return
	}
	location, err := time.LoadLocation(zone)
	if err != nil {
		location = time.UTC
	}
	q := r.URL.Query()
	start, end, err := agentReportWindow(time.Now(), location, q.Get("from"), q.Get("through"))
	if err != nil || !end.After(start) {
		problem(w, 400, "Choose a valid start and end date")
		return
	}
	team := q.Get("team")
	if team != "" {
		if !uuid(team) {
			problem(w, 400, "Invalid team")
			return
		}
		var exists bool
		if fail(w, s.Pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM teams WHERE workspace_id=$1 AND id=$2)`, a.Workspace, team).Scan(&exists)) {
			return
		}
		if !exists {
			problem(w, 404, "Team not found")
			return
		}
	}
	var rows, open json.RawMessage
	var started time.Time
	if fail(w, s.Pool.QueryRow(ctx, agentPerformanceSQL, a.Workspace, start, end, team).Scan(&rows, &open, &started)) {
		return
	}
	summary, err := s.teamSummary(ctx, a.Workspace, team, start, end, started)
	if fail(w, err) {
		return
	}
	respond(w, 200, map[string]any{
		"team": summary,
		"from": start.Format(reportDate), "through": end.AddDate(0, 0, -1).Format(reportDate),
		"timezone": location.String(), "reporting_started": started.In(location).Format(reportDate),
		"simulator": s.Local, "agents": rows, "open_now": open,
	})
}

// Each assignment a, with the event that ended it, the assignee's reply before
// then, and the first customer message that reply answered.
const assignmentReplyJoins = ` LEFT JOIN LATERAL (
   SELECT id,happened_at FROM agent_report_events f
   WHERE f.workspace_id=$1 AND f.conversation_id=a.conversation_id AND f.kind='unassigned'
     AND f.id>a.id ORDER BY f.id LIMIT 1
 ) ended ON true
 LEFT JOIN LATERAL (
   SELECT id,happened_at FROM agent_report_events f
   WHERE f.workspace_id=$1 AND f.conversation_id=a.conversation_id AND f.kind='reply'
     AND f.agent_id=a.agent_id AND f.id>a.id AND (ended.id IS NULL OR f.id<ended.id)
     AND f.happened_at<$3 ORDER BY f.id LIMIT 1
 ) reply ON true
 LEFT JOIN LATERAL (
   SELECT happened_at FROM agent_report_events f
   WHERE f.workspace_id=$1 AND f.conversation_id=a.conversation_id AND f.kind='inbound'
     AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.workspace_id=f.workspace_id AND m.id=f.message_id AND m.imported_history)
     AND f.id>a.id AND f.id<reply.id ORDER BY f.id LIMIT 1
 ) inbound ON true
`

// Team-wide figures for one period. A median cannot be built from per-agent ones.
const teamPeriodSQL = `
WITH period AS (
 SELECT * FROM agent_report_events
 WHERE workspace_id=$1 AND happened_at >= $2 AND happened_at < $3
   AND ($4='' OR team_id=nullif($4,'')::uuid)
)
SELECT (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY
          extract(epoch FROM reply.happened_at-greatest(a.happened_at,inbound.happened_at)))
 FROM period a
` + assignmentReplyJoins + ` WHERE a.kind='assigned'),
 (SELECT count(*) FROM period WHERE kind='closed' AND agent_id IS NOT NULL)
`

// Open chats, assigned or not, where the customer spoke last.
const waitingSQL = `
SELECT count(*),extract(epoch FROM clock_timestamp()-min(lm.created_at))::float8
FROM conversations c
LEFT JOIN teams t ON t.workspace_id=c.workspace_id AND t.is_default
JOIN LATERAL (SELECT created_at,direction FROM messages WHERE workspace_id=c.workspace_id AND conversation_id=c.id AND direction<>'note' ORDER BY position DESC LIMIT 1) lm ON lm.direction='inbound'
WHERE c.workspace_id=$1 AND c.status='open' AND ($2='' OR coalesce(c.team_id,t.id)=nullif($2,'')::uuid)
`

type teamSummary struct {
	Waiting            int      `json:"waiting"`
	LongestWait        *float64 `json:"longest_wait_seconds"`
	FirstReply         *float64 `json:"first_reply_seconds"`
	PreviousFirstReply *float64 `json:"previous_first_reply_seconds"`
	Resolved           int      `json:"resolved"`
	PreviousResolved   *int     `json:"previous_resolved"`
}

func (s *Server) teamSummary(ctx context.Context, workspace, team string, start, end, started time.Time) (teamSummary, error) {
	var out teamSummary
	if err := s.Pool.QueryRow(ctx, waitingSQL, workspace, team).Scan(&out.Waiting, &out.LongestWait); err != nil {
		return out, err
	}
	if err := s.Pool.QueryRow(ctx, teamPeriodSQL, workspace, start, end, team).Scan(&out.FirstReply, &out.Resolved); err != nil {
		return out, err
	}
	// The same number of calendar days, so a daylight-saving change cannot shift it.
	days := int(end.Sub(start).Round(24*time.Hour) / (24 * time.Hour))
	before := start.AddDate(0, 0, -days)
	if before.Before(started) {
		return out, nil
	}
	var resolved int
	err := s.Pool.QueryRow(ctx, teamPeriodSQL, workspace, before, start, team).Scan(&out.PreviousFirstReply, &resolved)
	out.PreviousResolved = &resolved
	return out, err
}

// Assignments use a start-date cohort with answers observed through the report
// end. Resolution and distinct reply counts use the time of their own events.
const agentPerformanceSQL = `
WITH period AS (
 SELECT * FROM agent_report_events
 WHERE workspace_id=$1 AND happened_at >= $2 AND happened_at < $3
   AND ($4='' OR team_id=nullif($4,'')::uuid)
), assignments AS (
 SELECT a.agent_id, count(*) AS assigned, count(*) FILTER (WHERE reply.id IS NULL AND ended.happened_at<$3) AS unanswered,
        count(reply.id) AS first_reply_samples,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY
          extract(epoch FROM reply.happened_at-greatest(a.happened_at,inbound.happened_at))) AS first_reply_seconds
 FROM period a
` + assignmentReplyJoins + ` WHERE a.kind='assigned' GROUP BY a.agent_id
), replies AS (
 SELECT agent_id,count(DISTINCT conversation_id) AS replied FROM period
 WHERE kind='reply' GROUP BY agent_id
), resolutions AS (
 SELECT c.agent_id,count(*) AS resolved,
        count(*) FILTER (WHERE opening.id IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM agent_report_events f WHERE f.workspace_id=$1 AND f.conversation_id=c.conversation_id
            AND f.kind='reply' AND f.id>opening.id AND f.id<c.id
        )) AS without_reply,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM c.happened_at-opening.happened_at)) AS resolve_seconds
 FROM period c
 LEFT JOIN LATERAL (
   SELECT id,happened_at FROM agent_report_events f
   WHERE f.workspace_id=$1 AND f.conversation_id=c.conversation_id AND f.kind='opened'
     AND f.id<c.id ORDER BY f.id DESC LIMIT 1
 ) opening ON true
 WHERE c.kind='closed' AND c.agent_id IS NOT NULL GROUP BY c.agent_id
), activity AS (
 SELECT agent_id,sum(extract(epoch FROM least(ended_at,$3)-greatest(started_at,$2))) AS active_seconds
 FROM agent_activity_intervals
 WHERE workspace_id=$1 AND ended_at>$2 AND ended_at<$3+interval '15 seconds' AND started_at<$3
   AND ($4='' OR team_id=nullif($4,'')::uuid)
 GROUP BY agent_id
), live AS (
 SELECT c.assigned_to AS agent_id,count(*) AS open_count
 FROM conversations c LEFT JOIN teams t ON t.workspace_id=c.workspace_id AND t.is_default
 WHERE c.workspace_id=$1 AND c.status='open' AND c.assigned_to IS NOT NULL
   AND ($4='' OR coalesce(c.team_id,t.id)=nullif($4,'')::uuid)
 GROUP BY c.assigned_to
), agents AS (
 SELECT user_id AS agent_id FROM workspace_members m
 WHERE workspace_id=$1 AND user_id IS NOT NULL AND ($4='' OR EXISTS(
   SELECT 1 FROM team_members tm WHERE tm.workspace_id=$1 AND tm.user_id=m.user_id AND tm.team_id=nullif($4,'')::uuid
 ))
 UNION SELECT agent_id FROM assignments
 UNION SELECT agent_id FROM replies
 UNION SELECT agent_id FROM resolutions
 UNION SELECT agent_id FROM activity
 UNION SELECT agent_id FROM live
), scores AS (
 SELECT ids.agent_id,coalesce(nullif(m.name,''),u.email,'Former teammate') AS name,
        coalesce(u.email,'') AS email, m.user_id IS NULL AS former,
        coalesce(a.assigned,0) AS assigned,coalesce(a.unanswered,0) AS unanswered,
        coalesce(a.first_reply_samples,0) AS first_reply_samples,a.first_reply_seconds,
        coalesce(r.replied,0) AS replied,coalesce(d.resolved,0) AS resolved,
        coalesce(d.without_reply,0) AS without_reply,d.resolve_seconds,
        coalesce(v.active_seconds,0) AS active_seconds
 FROM agents ids
 LEFT JOIN users u ON u.id=ids.agent_id
 LEFT JOIN workspace_members m ON m.workspace_id=$1 AND m.user_id=ids.agent_id
 LEFT JOIN assignments a USING (agent_id)
 LEFT JOIN replies r USING (agent_id)
 LEFT JOIN resolutions d USING (agent_id)
 LEFT JOIN activity v USING (agent_id)
)
SELECT coalesce((SELECT jsonb_agg(to_jsonb(scores) ORDER BY lower(name),agent_id) FROM scores),'[]'::jsonb),
       coalesce((SELECT jsonb_object_agg(agent_id,open_count) FROM live),'{}'::jsonb),
       (SELECT started_at FROM agent_reporting_start)
`

func (s *Server) sampleAgentActivity(w http.ResponseWriter, r *http.Request, a actor) {
	var input struct {
		Stream string `json:"stream"`
		Number int32  `json:"number"`
		Pause  bool   `json:"pause"`
	}
	if !decode(w, r, &input) {
		return
	}
	if !uuid(input.Stream) || input.Number < 1 {
		problem(w, 400, "Invalid activity sample")
		return
	}
	ctx := r.Context()
	conversation := r.PathValue("conversation")
	tx, err := s.Pool.Begin(ctx)
	if fail(w, err) {
		return
	}
	defer tx.Rollback(ctx)
	// A single lease per workspace member serializes competing devices and tabs.
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('agent-activity:' || $1 || ':' || $2,0))`, a.Workspace, a.ID); fail(w, err) {
		return
	}
	var allowed bool
	if fail(w, tx.QueryRow(ctx, `SELECT can_access_conversation($1,$2,$3)`, a.Workspace, a.ID, conversation).Scan(&allowed)) {
		return
	}
	if !allowed {
		problem(w, 404, "Conversation not found")
		return
	}
	_, err = tx.Exec(ctx, agentActivitySQL, a.Workspace, a.ID, conversation, input.Stream, input.Number, input.Pause)
	if fail(w, err) || fail(w, tx.Commit(ctx)) {
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

const agentActivitySQL = `
WITH sample AS (
 SELECT c.workspace_id,$2::uuid AS agent_id,c.id AS conversation_id,coalesce(c.team_id,t.id) AS team_id,
        $4::uuid AS stream_id,$5::integer AS sample_number,clock_timestamp() AS sampled_at,NOT $6::boolean AS active
 FROM conversations c LEFT JOIN teams t ON t.workspace_id=c.workspace_id AND t.is_default
 WHERE c.workspace_id=$1 AND c.id=$3
), previous AS (
 SELECT * FROM agent_activity_sessions WHERE workspace_id=$1 AND agent_id=$2
), accepted AS (
 SELECT s.* FROM sample s LEFT JOIN previous p ON true
 WHERE (s.stream_id=p.stream_id AND s.sample_number>p.sample_number)
    OR (s.active AND (p.stream_id IS NULL OR (s.stream_id<>p.stream_id AND
        (NOT p.active OR s.sampled_at>p.sampled_at+interval '20 seconds'))))
), credited AS (
 INSERT INTO agent_activity_intervals(workspace_id,agent_id,conversation_id,team_id,started_at,ended_at)
 SELECT s.workspace_id,s.agent_id,s.conversation_id,s.team_id,
        greatest(p.sampled_at,s.sampled_at-interval '15 seconds'),s.sampled_at
 FROM accepted s JOIN previous p ON p.stream_id=s.stream_id AND p.conversation_id=s.conversation_id
 WHERE s.active AND p.active AND s.sample_number::bigint=p.sample_number::bigint+1
   AND s.team_id IS NOT DISTINCT FROM p.team_id
   AND s.sampled_at>p.sampled_at AND s.sampled_at<=p.sampled_at+interval '20 seconds'
)
INSERT INTO agent_activity_sessions SELECT * FROM accepted
ON CONFLICT(workspace_id,agent_id) DO UPDATE SET
 conversation_id=excluded.conversation_id,team_id=excluded.team_id,stream_id=excluded.stream_id,
 sample_number=excluded.sample_number,sampled_at=excluded.sampled_at,active=excluded.active
`
