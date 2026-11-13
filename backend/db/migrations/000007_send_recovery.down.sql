BEGIN;
ALTER TABLE delivery_events DROP CONSTRAINT delivery_events_pkey;
ALTER TABLE delivery_events ADD PRIMARY KEY(provider_id,state);
ALTER TABLE messages DROP COLUMN send_phone_id;
ALTER TABLE messages DROP COLUMN send_started_at;
COMMIT;
