-- Meta refused messages for a payment problem. One row for each workspace: the
-- alert is open until cleared_at is set.
CREATE TABLE payment_alerts (
  workspace_id UUID PRIMARY KEY REFERENCES workspaces(id) ON DELETE CASCADE,
  waba_id TEXT NOT NULL,
  blocked_at TIMESTAMPTZ NOT NULL,
  cleared_at TIMESTAMPTZ
);
-- Why Meta failed a delivery. 0 when Meta gave no code.
ALTER TABLE delivery_events ADD COLUMN error_code INTEGER NOT NULL DEFAULT 0;
