-- Applying this migration again gives workspaces new numbers, so short links
-- shared before the rollback stop working.
DROP TRIGGER number_conversation ON conversations;
DROP FUNCTION number_conversation();
ALTER TABLE conversations DROP COLUMN number;
ALTER TABLE workspaces DROP COLUMN number;
ALTER TABLE workspaces DROP COLUMN last_conversation_number;
DROP FUNCTION new_workspace_number();
