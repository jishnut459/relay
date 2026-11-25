UPDATE messages
SET state='failed', failure='Automations were removed'
WHERE direction='outbound' AND client_key IS NULL AND state IN ('queued','retrying');

ALTER TABLE workspaces DROP CONSTRAINT IF EXISTS active_workflow_fk;
ALTER TABLE workspaces DROP COLUMN IF EXISTS workflow_id;
DROP TABLE IF EXISTS workflow_runs;
DROP TABLE IF EXISTS workflow_versions;
DROP TABLE IF EXISTS workflow_drafts;
ALTER TABLE conversations DROP COLUMN IF EXISTS human;
