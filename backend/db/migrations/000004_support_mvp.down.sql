DROP TABLE audit,workflow_runs;
ALTER TABLE workspaces DROP CONSTRAINT active_workflow_fk;
ALTER TABLE workspaces DROP COLUMN workflow_id;
DROP TABLE workflow_versions,workflow_drafts,delivery_events,webhook_events,messages,media,conversations,contacts,connections,invitations;
DROP INDEX members_user_unique;
ALTER TABLE workspace_members DROP COLUMN available,DROP COLUMN role,DROP COLUMN user_id;
ALTER TABLE workspace_members ALTER COLUMN id DROP DEFAULT;
ALTER TABLE workspaces DROP COLUMN profile;
ALTER TABLE workspaces ALTER COLUMN id DROP DEFAULT;
