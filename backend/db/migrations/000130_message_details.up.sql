-- What a customer's message holds besides its text: a file name, a place or
-- shared contacts. Empty for every other message.
ALTER TABLE messages ADD COLUMN details JSONB NOT NULL DEFAULT '{}';
-- Meta's ID of the message that the customer replied to.
ALTER TABLE messages ADD COLUMN reply_to TEXT NOT NULL DEFAULT '';
-- Opening a file looks up the message that holds it.
CREATE INDEX messages_media ON messages(workspace_id,media_id) WHERE media_id IS NOT NULL;
-- Customers can send any file up to 16 MiB. Uploads keep their own limits.
ALTER TABLE media DROP CONSTRAINT media_data_check;
ALTER TABLE media ADD CONSTRAINT media_data_check CHECK(octet_length(data)<=16777216);
