UPDATE messages SET state='failed',failure='Automation delivery rolled back'
WHERE automation_id IS NOT NULL AND state IN ('queued','retrying');
ALTER TABLE messages DROP COLUMN automation_id, DROP COLUMN automation_interactive, DROP COLUMN inbound_choice_id;
DROP TABLE automation_runs, automation_sessions;
ALTER TABLE automations DROP COLUMN live_version;
DROP TABLE automation_versions, automations;
