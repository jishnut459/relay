-- The parts of a sent template, so the inbox can draw it as WhatsApp does. The
-- body column keeps the whole message as text. Empty for every other message.
ALTER TABLE messages ADD COLUMN template_layout JSONB NOT NULL DEFAULT '{}';
