UPDATE embedded_signup_attempts SET state='restart',secret=NULL WHERE state='needs_pin';
ALTER TABLE embedded_signup_attempts DROP CONSTRAINT embedded_signup_attempts_state_check,
    ADD CONSTRAINT embedded_signup_attempts_state_check CHECK (state IN
        ('waiting', 'exchanging', 'pending', 'registering', 'retry_registration', 'registered', 'connected', 'cancelled', 'restart'));
ALTER TABLE embedded_signup_attempts DROP COLUMN signup_type, DROP COLUMN messaging_account_ids;
ALTER TABLE connections DROP COLUMN account_type, DROP COLUMN coexistence_attempt_id, DROP COLUMN coexistence_history;
ALTER TABLE messages DROP COLUMN imported_history;
