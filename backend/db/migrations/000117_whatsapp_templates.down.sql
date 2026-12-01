-- A previous worker only understands positional arrays. Preserve the message
-- history and delivery reconciliation for a send that may already have left.
UPDATE messages
SET state = 'failed', failure = 'Template sending changed during rollback. Choose a template and send a new reply.'
WHERE template_name <> '' AND jsonb_typeof(template_values) = 'object'
  AND state IN ('queued', 'retrying');

ALTER TABLE messages DROP COLUMN template_version;
DROP TABLE whatsapp_template_attempts;
DROP TABLE whatsapp_template_drafts;
