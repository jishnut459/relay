-- Short numbers for addresses and people. The UUIDs stay the real keys.

-- Random, so that a number does not tell how many workspaces there are.
CREATE FUNCTION new_workspace_number() RETURNS INTEGER LANGUAGE plpgsql AS $$
DECLARE candidate INTEGER;
BEGIN
 -- One at a time, or two new workspaces could pick the same free number.
 PERFORM pg_advisory_xact_lock(hashtextextended('workspace-number',0));
 LOOP
  candidate := 100000 + floor(random()*900000)::integer;
  EXIT WHEN NOT EXISTS (SELECT 1 FROM workspaces WHERE number=candidate);
 END LOOP;
 RETURN candidate;
END $$;
ALTER TABLE workspaces ADD COLUMN number INTEGER UNIQUE;
ALTER TABLE workspaces ADD COLUMN last_conversation_number INTEGER NOT NULL DEFAULT 0;
DO $$
DECLARE w UUID;
BEGIN
 FOR w IN SELECT id FROM workspaces LOOP
  UPDATE workspaces SET number=new_workspace_number() WHERE id=w;
 END LOOP;
END $$;
ALTER TABLE workspaces ALTER COLUMN number SET DEFAULT new_workspace_number();
ALTER TABLE workspaces ALTER COLUMN number SET NOT NULL;

-- Existing chats are numbered by their first message.
ALTER TABLE conversations ADD COLUMN number INTEGER;
UPDATE conversations c SET number=n.number FROM (
 SELECT c.id,row_number() OVER (PARTITION BY c.workspace_id ORDER BY m.first NULLS LAST,c.id) AS number
 FROM conversations c LEFT JOIN (
  SELECT workspace_id,conversation_id,min(position) AS first FROM messages GROUP BY 1,2
 ) m ON m.workspace_id=c.workspace_id AND m.conversation_id=c.id
) n WHERE n.id=c.id;
UPDATE workspaces w SET last_conversation_number=n.last FROM (
 SELECT workspace_id,max(number) AS last FROM conversations GROUP BY 1
) n WHERE n.workspace_id=w.id;
ALTER TABLE conversations ALTER COLUMN number SET NOT NULL;
ALTER TABLE conversations ADD CONSTRAINT conversations_workspace_number_key UNIQUE(workspace_id,number);

-- A trigger, so that an API of the previous version can still add chats.
CREATE FUNCTION number_conversation() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
 -- Every message arrives as an insert that may meet its existing chat. Those
 -- must not use up numbers.
 SELECT number INTO NEW.number FROM conversations
  WHERE workspace_id=NEW.workspace_id AND contact_id=NEW.contact_id;
 IF NOT FOUND THEN
  UPDATE workspaces SET last_conversation_number=last_conversation_number+1
   WHERE id=NEW.workspace_id RETURNING last_conversation_number INTO NEW.number;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER number_conversation BEFORE INSERT ON conversations
 FOR EACH ROW EXECUTE FUNCTION number_conversation();
