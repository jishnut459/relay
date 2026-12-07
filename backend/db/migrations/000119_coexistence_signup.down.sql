ALTER TABLE embedded_signup_attempts DROP COLUMN signup_type, DROP COLUMN messaging_account_ids;
ALTER TABLE connections DROP COLUMN account_type, DROP COLUMN coexistence_attempt_id, DROP COLUMN coexistence_history;
ALTER TABLE messages DROP COLUMN imported_history;
