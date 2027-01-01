-- Stored files are kept; only new files are limited again.
ALTER TABLE media DROP CONSTRAINT media_data_check;
ALTER TABLE media ADD CONSTRAINT media_data_check CHECK(octet_length(data)<=CASE WHEN content_type='video/mp4' THEN 16777216 ELSE 5242880 END) NOT VALID;
DROP INDEX messages_media;
ALTER TABLE messages DROP COLUMN reply_to;
ALTER TABLE messages DROP COLUMN details;
