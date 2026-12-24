-- Video template headers need up to 16 MiB; other files stay at 5 MiB.
ALTER TABLE media DROP CONSTRAINT media_data_check;
ALTER TABLE media ADD CONSTRAINT media_data_check CHECK(octet_length(data)<=CASE WHEN content_type='video/mp4' THEN 16777216 ELSE 5242880 END);
