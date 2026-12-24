-- Stored videos are kept; only new files are limited again.
ALTER TABLE media DROP CONSTRAINT media_data_check;
ALTER TABLE media ADD CONSTRAINT media_data_check CHECK(octet_length(data)<=5242880) NOT VALID;
