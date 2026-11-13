ALTER TABLE messages ADD COLUMN send_started_at TIMESTAMPTZ;
ALTER TABLE messages ADD COLUMN send_phone_id TEXT NOT NULL DEFAULT '';
ALTER TABLE delivery_events DROP CONSTRAINT delivery_events_pkey;
ALTER TABLE delivery_events ADD PRIMARY KEY(provider_id,state,phone_id);
