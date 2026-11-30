CREATE TABLE agent_reporting_start (
 singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (singleton),
 started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
INSERT INTO agent_reporting_start DEFAULT VALUES;

CREATE TABLE agent_report_events (
 id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 conversation_id UUID NOT NULL,
 team_id UUID,
 kind TEXT NOT NULL CHECK (kind IN ('opened','closed','assigned','unassigned','inbound','reply')),
 agent_id UUID,
 actor_id UUID,
 message_id UUID,
 happened_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX agent_report_period ON agent_report_events(workspace_id,kind,happened_at);
CREATE INDEX agent_report_conversation ON agent_report_events(workspace_id,conversation_id,kind,id);
CREATE UNIQUE INDEX agent_report_message ON agent_report_events(workspace_id,message_id) WHERE message_id IS NOT NULL;

ALTER TABLE messages ADD COLUMN report_sender_id UUID;

-- Record real row transitions so manual changes, inbound reopen and routing use
-- the same path. The caller may attach the authenticated actor to its transaction.
CREATE FUNCTION capture_agent_conversation_events() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
 event_actor UUID := nullif(current_setting('relay.report_actor',true),'')::uuid;
 default_team UUID;
 prior_team UUID;
 next_team UUID;
 opened BOOLEAN;
 closed BOOLEAN;
 assignment_changed BOOLEAN;
 event_at TIMESTAMPTZ := clock_timestamp();
BEGIN
 IF TG_OP='UPDATE' AND (OLD.status,OLD.assigned_to,OLD.team_id)
     IS NOT DISTINCT FROM (NEW.status,NEW.assigned_to,NEW.team_id) THEN
  RETURN NEW;
 END IF;
 SELECT id INTO default_team FROM teams WHERE workspace_id=NEW.workspace_id AND is_default;
 next_team := coalesce(NEW.team_id,default_team);
 prior_team := coalesce(OLD.team_id,default_team);
 opened := NEW.status='open' AND (TG_OP='INSERT' OR OLD.status='closed');
 closed := TG_OP='UPDATE' AND OLD.status='open' AND NEW.status='closed';
 assignment_changed := NEW.assigned_to IS DISTINCT FROM OLD.assigned_to OR next_team IS DISTINCT FROM prior_team;

 IF TG_OP='UPDATE' AND OLD.status='open' AND OLD.assigned_to IS NOT NULL AND (closed OR assignment_changed) THEN
  INSERT INTO agent_report_events(workspace_id,conversation_id,team_id,kind,agent_id,actor_id,happened_at)
  VALUES(NEW.workspace_id,NEW.id,prior_team,'unassigned',OLD.assigned_to,event_actor,event_at);
 END IF;
 IF opened OR closed THEN
  INSERT INTO agent_report_events(workspace_id,conversation_id,team_id,kind,agent_id,actor_id,happened_at)
  VALUES(NEW.workspace_id,NEW.id,next_team,CASE WHEN opened THEN 'opened' ELSE 'closed' END,event_actor,event_actor,event_at);
 END IF;
 IF NEW.status='open' AND NEW.assigned_to IS NOT NULL AND (opened OR assignment_changed) THEN
  INSERT INTO agent_report_events(workspace_id,conversation_id,team_id,kind,agent_id,actor_id,happened_at)
  VALUES(NEW.workspace_id,NEW.id,next_team,'assigned',NEW.assigned_to,event_actor,event_at);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER agent_report_conversations AFTER INSERT OR UPDATE OF status,assigned_to,team_id
 ON conversations FOR EACH ROW EXECUTE FUNCTION capture_agent_conversation_events();

CREATE FUNCTION capture_agent_message_events() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT ((TG_OP='INSERT' AND NEW.direction='inbound') OR
     (NEW.direction='outbound' AND NEW.report_sender_id IS NOT NULL AND NEW.provider_id IS NOT NULL AND
      (TG_OP='INSERT' OR OLD.provider_id IS NULL))) THEN
  RETURN NEW;
 END IF;
 INSERT INTO agent_report_events(workspace_id,conversation_id,team_id,kind,agent_id,actor_id,message_id)
 SELECT NEW.workspace_id,c.id,coalesce(c.team_id,t.id),
  CASE WHEN NEW.direction='inbound' THEN 'inbound' ELSE 'reply' END,
  NEW.report_sender_id,NEW.report_sender_id,NEW.id
 FROM conversations c LEFT JOIN teams t ON t.workspace_id=c.workspace_id AND t.is_default
 WHERE c.workspace_id=NEW.workspace_id AND c.id=NEW.conversation_id
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
CREATE TRIGGER agent_report_messages AFTER INSERT OR UPDATE OF provider_id
 ON messages FOR EACH ROW EXECUTE FUNCTION capture_agent_message_events();

CREATE TABLE agent_activity_sessions (
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 agent_id UUID NOT NULL,
 conversation_id UUID NOT NULL,
 team_id UUID,
 stream_id UUID NOT NULL,
 sample_number INTEGER NOT NULL,
 sampled_at TIMESTAMPTZ NOT NULL,
 active BOOLEAN NOT NULL,
 PRIMARY KEY(workspace_id,agent_id)
);
CREATE TABLE agent_activity_intervals (
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 agent_id UUID NOT NULL,
 conversation_id UUID NOT NULL,
 team_id UUID,
 started_at TIMESTAMPTZ NOT NULL,
 ended_at TIMESTAMPTZ NOT NULL,
 CHECK (ended_at > started_at AND ended_at <= started_at + interval '15 seconds'),
 PRIMARY KEY(workspace_id,agent_id,ended_at)
);
CREATE INDEX agent_activity_period ON agent_activity_intervals(workspace_id,ended_at);
