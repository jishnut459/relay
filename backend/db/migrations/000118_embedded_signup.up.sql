CREATE TABLE embedded_signup_attempts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_id UUID NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '30 minutes',
    state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN
        ('waiting', 'exchanging', 'pending', 'registering', 'retry_registration', 'registered', 'connected', 'cancelled', 'restart')),
    waba_id TEXT NOT NULL DEFAULT '',
    phone_id TEXT NOT NULL DEFAULT '',
    secret BYTEA,
    UNIQUE (workspace_id, session_id)
);
CREATE INDEX embedded_signup_expiry_idx ON embedded_signup_attempts(expires_at);
CREATE INDEX embedded_signup_session_idx ON embedded_signup_attempts(session_id);
