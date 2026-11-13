ALTER TABLE messages ADD COLUMN media_source JSONB;
ALTER TABLE messages ADD COLUMN media_state TEXT NOT NULL DEFAULT '' CHECK(media_state IN ('','pending','ready','failed','unsupported'));
ALTER TABLE messages ADD COLUMN media_failure TEXT NOT NULL DEFAULT '';
