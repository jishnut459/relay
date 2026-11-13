ALTER TABLE messages ADD COLUMN template_values JSONB NOT NULL DEFAULT '[]'::jsonb;
