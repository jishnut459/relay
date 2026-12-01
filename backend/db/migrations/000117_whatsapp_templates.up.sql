CREATE TABLE whatsapp_template_drafts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    definition JSONB NOT NULL,
    revision INTEGER NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (workspace_id, id)
);

CREATE TABLE whatsapp_template_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL,
    draft_id UUID NOT NULL,
    mode TEXT NOT NULL,
    waba_id TEXT NOT NULL,
    name TEXT NOT NULL,
    language TEXT NOT NULL,
    definition JSONB NOT NULL,
    state TEXT NOT NULL CHECK (state IN ('submitting', 'uncertain', 'submitted', 'failed', 'absent')),
    provider_id TEXT NOT NULL DEFAULT '',
    provider_status TEXT NOT NULL DEFAULT '',
    provider_category TEXT NOT NULL DEFAULT '',
    rejection TEXT NOT NULL DEFAULT '',
    failure TEXT NOT NULL DEFAULT '',
    started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
    FOREIGN KEY (workspace_id, draft_id) REFERENCES whatsapp_template_drafts(workspace_id, id) ON DELETE CASCADE
);

CREATE INDEX whatsapp_template_attempts_draft ON whatsapp_template_attempts(workspace_id, draft_id, started_at DESC);

CREATE UNIQUE INDEX whatsapp_template_attempts_active_draft
    ON whatsapp_template_attempts(workspace_id, draft_id)
    WHERE state IN ('submitting', 'uncertain', 'submitted');

CREATE UNIQUE INDEX whatsapp_template_attempts_active_name
    ON whatsapp_template_attempts(workspace_id, mode, waba_id, name, language)
    WHERE state IN ('submitting', 'uncertain', 'submitted');

ALTER TABLE messages ADD COLUMN template_version TEXT NOT NULL DEFAULT '';
