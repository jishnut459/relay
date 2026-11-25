ALTER TABLE workspace_members ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE workspace_members ADD COLUMN assigned_only BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE teams (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 120),
 is_default BOOLEAN NOT NULL DEFAULT false,
 UNIQUE(workspace_id,id)
);
CREATE UNIQUE INDEX teams_name_unique ON teams(workspace_id,lower(name));
CREATE UNIQUE INDEX teams_default_unique ON teams(workspace_id) WHERE is_default;
CREATE TABLE team_members (
 workspace_id UUID NOT NULL, team_id UUID NOT NULL, user_id UUID NOT NULL,
 PRIMARY KEY(workspace_id,team_id,user_id),
 FOREIGN KEY(workspace_id,team_id) REFERENCES teams(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,user_id) REFERENCES workspace_members(workspace_id,user_id) ON DELETE CASCADE
);
INSERT INTO teams(workspace_id,name,is_default) SELECT id,'Default team',true FROM workspaces;
INSERT INTO team_members SELECT m.workspace_id,t.id,m.user_id FROM workspace_members m JOIN teams t ON t.workspace_id=m.workspace_id AND t.is_default WHERE m.user_id IS NOT NULL;
CREATE FUNCTION create_default_team() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN INSERT INTO teams(workspace_id,name,is_default) VALUES(NEW.id,'Default team',true); RETURN NEW; END $$;
CREATE TRIGGER workspace_default_team AFTER INSERT ON workspaces FOR EACH ROW EXECUTE FUNCTION create_default_team();
CREATE FUNCTION join_default_team() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.user_id IS NOT NULL THEN
  INSERT INTO team_members SELECT NEW.workspace_id,id,NEW.user_id FROM teams WHERE workspace_id=NEW.workspace_id AND is_default ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER member_default_team AFTER INSERT ON workspace_members FOR EACH ROW EXECUTE FUNCTION join_default_team();
ALTER TABLE conversations ADD COLUMN team_id UUID;
ALTER TABLE conversations ADD CONSTRAINT conversation_team_fk FOREIGN KEY(workspace_id,team_id) REFERENCES teams(workspace_id,id);
CREATE INDEX conversations_team ON conversations(workspace_id,team_id);
ALTER TABLE invitations ADD COLUMN id UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE;
ALTER TABLE invitations ADD COLUMN name TEXT NOT NULL DEFAULT '';
ALTER TABLE invitations ADD COLUMN assigned_only BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE invitations ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE invitations ADD COLUMN created_by UUID REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE invitations ADD CONSTRAINT invitations_workspace_id_unique UNIQUE(workspace_id,id);
-- Retain only the newest link when older clients created duplicate invitations.
DELETE FROM invitations a USING invitations b WHERE a.workspace_id=b.workspace_id AND a.email=b.email AND (a.expires_at,a.id)<(b.expires_at,b.id);
CREATE UNIQUE INDEX invitations_email_unique ON invitations(workspace_id,email);
CREATE TABLE invitation_teams (
 workspace_id UUID NOT NULL, invitation_id UUID NOT NULL, team_id UUID NOT NULL,
 PRIMARY KEY(invitation_id,team_id),
 FOREIGN KEY(workspace_id,invitation_id) REFERENCES invitations(workspace_id,id) ON DELETE CASCADE,
 FOREIGN KEY(workspace_id,team_id) REFERENCES teams(workspace_id,id) ON DELETE CASCADE
);
CREATE FUNCTION can_access_conversation(w UUID,u UUID,c UUID) RETURNS BOOLEAN LANGUAGE sql STABLE AS $$
 SELECT EXISTS(
  SELECT 1 FROM workspace_members m JOIN conversations v ON v.workspace_id=m.workspace_id
  WHERE m.workspace_id=w AND m.user_id=u AND v.id=c AND
  (m.role IN ('owner','admin') OR (
   (NOT m.assigned_only OR v.assigned_to=u) AND EXISTS(
    SELECT 1 FROM team_members tm JOIN teams t ON t.workspace_id=tm.workspace_id AND t.id=tm.team_id
    WHERE tm.workspace_id=w AND tm.user_id=u AND (t.is_default OR t.id=v.team_id)
   )
  ))
 )
$$;

ALTER TABLE media ADD COLUMN uploaded_by UUID REFERENCES users(id) ON DELETE SET NULL;
