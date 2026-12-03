CREATE TABLE automations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name text NOT NULL,
    graph jsonb NOT NULL,
    revision integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','paused')),
    live_version uuid,
    live_trigger text,
    live_keyword text,
    UNIQUE (workspace_id, id)
);
CREATE UNIQUE INDEX automations_live_trigger ON automations (workspace_id, live_trigger, live_keyword) WHERE status='live';

CREATE TABLE automation_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL,
    automation_id uuid NOT NULL,
    phone_id text NOT NULL,
    graph jsonb NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, automation_id, id),
    FOREIGN KEY (workspace_id, automation_id) REFERENCES automations(workspace_id, id) ON DELETE CASCADE
);
ALTER TABLE automations ADD FOREIGN KEY (workspace_id,id,live_version) REFERENCES automation_versions(workspace_id,automation_id,id);

CREATE TABLE automation_sessions (
    workspace_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    automation_id uuid NOT NULL,
    version_id uuid NOT NULL,
    step text NOT NULL,
    variables jsonb NOT NULL,
    prompt uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
    received_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, conversation_id),
    FOREIGN KEY (workspace_id, conversation_id) REFERENCES conversations(workspace_id,id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, automation_id, version_id) REFERENCES automation_versions(workspace_id,automation_id,id) ON DELETE CASCADE
);

CREATE TABLE automation_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    workspace_id uuid NOT NULL,
    automation_id uuid NOT NULL,
    conversation_id uuid NOT NULL,
    outcome text NOT NULL,
    reason text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    FOREIGN KEY (workspace_id, automation_id) REFERENCES automations(workspace_id,id) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, conversation_id) REFERENCES conversations(workspace_id,id) ON DELETE CASCADE
);
CREATE INDEX automation_runs_latest ON automation_runs(workspace_id,automation_id,id DESC);

ALTER TABLE messages ADD COLUMN automation_id uuid, ADD COLUMN automation_interactive jsonb, ADD COLUMN inbound_choice_id text;
ALTER TABLE messages ADD FOREIGN KEY (workspace_id,automation_id) REFERENCES automations(workspace_id,id);
