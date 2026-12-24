-- A previous worker cannot fill header or button values. Preserve history and
-- reconciliation for a send that may already have left.
UPDATE messages
SET state = 'failed', failure = 'Template sending changed during rollback. Choose a template and send a new reply.'
WHERE template_extra <> '{}' AND state IN ('queued', 'retrying');

ALTER TABLE messages DROP COLUMN template_extra;
