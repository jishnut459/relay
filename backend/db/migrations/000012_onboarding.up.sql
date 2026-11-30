-- Unattributed historical messages deliberately do not certify onboarding.
ALTER TABLE messages ADD COLUMN connection_mode TEXT NOT NULL DEFAULT '' CHECK(connection_mode IN ('','fake','live'));
ALTER TABLE messages ADD COLUMN connection_phone_id TEXT NOT NULL DEFAULT '';
ALTER TABLE connections ADD COLUMN display_phone TEXT NOT NULL DEFAULT '';
CREATE INDEX messages_onboarding ON messages(workspace_id,connection_mode,connection_phone_id,position) WHERE direction='inbound';
