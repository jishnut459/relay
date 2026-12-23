CREATE FUNCTION in_conversation_team(w UUID,u UUID,c UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM workspace_members m JOIN conversations v ON v.workspace_id=m.workspace_id
  WHERE m.workspace_id=w AND m.user_id=u AND v.id=c AND
  (m.role IN ('owner','admin') OR EXISTS(
   SELECT 1 FROM team_members tm JOIN teams t ON t.workspace_id=tm.workspace_id AND t.id=tm.team_id
   WHERE tm.workspace_id=w AND tm.user_id=u AND (t.is_default OR t.id=v.team_id)
  ))
 )
$$;

-- Agents see only the chats assigned to them.
CREATE OR REPLACE FUNCTION can_access_conversation(w UUID,u UUID,c UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT in_conversation_team(w,u,c) AND EXISTS(
  SELECT 1 FROM workspace_members m JOIN conversations v ON v.workspace_id=m.workspace_id
  WHERE m.workspace_id=w AND m.user_id=u AND v.id=c AND (m.role IN ('owner','admin') OR v.assigned_to=u)
 )
$$;
