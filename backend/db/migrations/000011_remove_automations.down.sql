-- Schema-only rollback. Backups are required to recover removed workflow data.
CREATE TABLE workflow_drafts (
 workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
 graph JSONB NOT NULL
);
CREATE TABLE workflow_versions (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 graph JSONB NOT NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 UNIQUE(workspace_id,id)
);
ALTER TABLE workspaces ADD COLUMN workflow_id UUID;
ALTER TABLE workspaces ADD CONSTRAINT active_workflow_fk
 FOREIGN KEY(id,workflow_id) REFERENCES workflow_versions(workspace_id,id);
CREATE TABLE workflow_runs (
 workspace_id UUID NOT NULL,
 conversation_id UUID NOT NULL,
 version_id UUID NOT NULL,
 node_id TEXT NOT NULL,
 done BOOLEAN NOT NULL DEFAULT false,
 PRIMARY KEY(workspace_id,conversation_id),
 FOREIGN KEY(workspace_id,conversation_id) REFERENCES conversations(workspace_id,id),
 FOREIGN KEY(workspace_id,version_id) REFERENCES workflow_versions(workspace_id,id)
);
ALTER TABLE conversations ADD COLUMN human BOOLEAN NOT NULL DEFAULT false;
