CREATE TABLE pending_signups (
    email TEXT PRIMARY KEY CHECK (email = lower(email) AND char_length(email) > 3),
    token_hash BYTEA NOT NULL UNIQUE,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
