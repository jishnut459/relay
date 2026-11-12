ALTER TABLE workspaces ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE workspaces ADD COLUMN profile JSONB NOT NULL DEFAULT '{}';
ALTER TABLE workspace_members ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE workspace_members ADD COLUMN user_id UUID REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE workspace_members ADD COLUMN role TEXT NOT NULL DEFAULT 'agent' CHECK(role IN ('owner','admin','agent'));
ALTER TABLE workspace_members ADD COLUMN available BOOLEAN NOT NULL DEFAULT true;
CREATE UNIQUE INDEX members_user_unique ON workspace_members(workspace_id,user_id);
CREATE TABLE invitations (
 token_hash BYTEA PRIMARY KEY,workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('admin','agent')),expires_at TIMESTAMPTZ NOT NULL
);
CREATE TABLE connections (
 workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 mode TEXT NOT NULL CHECK(mode IN ('fake','live')),phone_id TEXT NOT NULL UNIQUE,waba_id TEXT NOT NULL DEFAULT '',
 secret BYTEA NOT NULL,status TEXT NOT NULL CHECK(status IN ('connected','disconnected')), created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE contacts (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 phone TEXT NOT NULL,name TEXT NOT NULL, UNIQUE(workspace_id,phone),UNIQUE(workspace_id,id)
);
CREATE TABLE conversations (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 contact_id UUID NOT NULL,assigned_to UUID REFERENCES users(id),status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
 unread INTEGER NOT NULL DEFAULT 0,last_inbound TIMESTAMPTZ,updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 human BOOLEAN NOT NULL DEFAULT false,tags TEXT[] NOT NULL DEFAULT '{}',UNIQUE(workspace_id,contact_id),UNIQUE(workspace_id,id),
 FOREIGN KEY(workspace_id,contact_id) REFERENCES contacts(workspace_id,id)
);
CREATE TABLE media (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 content_type TEXT NOT NULL, data BYTEA NOT NULL CHECK(octet_length(data)<=5242880),UNIQUE(workspace_id,id)
);
CREATE TABLE messages (
 position BIGSERIAL UNIQUE,
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 conversation_id UUID NOT NULL,direction TEXT NOT NULL CHECK(direction IN ('inbound','outbound','note')),
 body TEXT NOT NULL DEFAULT '',media_id UUID,provider_id TEXT UNIQUE,client_key TEXT,
 state TEXT NOT NULL DEFAULT 'received',failure TEXT NOT NULL DEFAULT '',template_name TEXT NOT NULL DEFAULT '',template_language TEXT NOT NULL DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 FOREIGN KEY(workspace_id,conversation_id) REFERENCES conversations(workspace_id,id),
 FOREIGN KEY(workspace_id,media_id) REFERENCES media(workspace_id,id),UNIQUE(workspace_id,client_key)
);
CREATE INDEX messages_history ON messages(workspace_id,conversation_id,position);
CREATE TABLE webhook_events (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),digest TEXT NOT NULL UNIQUE,payload JSONB NOT NULL,processed_at TIMESTAMPTZ,created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE delivery_events (
 provider_id TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('sent','delivered','read','failed')),phone_id TEXT NOT NULL,
 PRIMARY KEY(provider_id,state)
);
CREATE TABLE workflow_drafts (workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,graph JSONB NOT NULL);
CREATE TABLE workflow_versions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 graph JSONB NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now(),UNIQUE(workspace_id,id)
);
ALTER TABLE workspaces ADD COLUMN workflow_id UUID;
ALTER TABLE workspaces ADD CONSTRAINT active_workflow_fk FOREIGN KEY(id,workflow_id) REFERENCES workflow_versions(workspace_id,id);
CREATE TABLE workflow_runs (
 workspace_id UUID NOT NULL,conversation_id UUID NOT NULL,version_id UUID NOT NULL,node_id TEXT NOT NULL,done BOOLEAN NOT NULL DEFAULT false,
 PRIMARY KEY(workspace_id,conversation_id),FOREIGN KEY(workspace_id,conversation_id) REFERENCES conversations(workspace_id,id),
 FOREIGN KEY(workspace_id,version_id) REFERENCES workflow_versions(workspace_id,id)
);
CREATE TABLE audit (
 id BIGSERIAL PRIMARY KEY,workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 conversation_id UUID,user_id UUID REFERENCES users(id),action TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX audit_workspace ON audit(workspace_id,id);
