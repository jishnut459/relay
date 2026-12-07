ALTER TABLE connections
    ADD COLUMN account_type TEXT NOT NULL DEFAULT 'dedicated'
    CHECK (account_type IN ('dedicated', 'coexistence')),
    ADD COLUMN coexistence_attempt_id UUID,
    ADD COLUMN coexistence_history TEXT NOT NULL DEFAULT '';

ALTER TABLE embedded_signup_attempts
    ADD COLUMN signup_type TEXT NOT NULL DEFAULT 'dedicated'
    CHECK (signup_type IN ('dedicated', 'coexistence', 'v5')),
    ADD COLUMN messaging_account_ids TEXT[] NOT NULL DEFAULT '{}';

ALTER TABLE embedded_signup_attempts DROP CONSTRAINT embedded_signup_attempts_state_check,
    ADD CONSTRAINT embedded_signup_attempts_state_check CHECK (state IN
        ('waiting', 'exchanging', 'pending', 'needs_pin', 'registering', 'retry_registration', 'registered', 'connected', 'cancelled', 'restart'));

ALTER TABLE messages ADD COLUMN imported_history BOOLEAN NOT NULL DEFAULT false;
