DROP INDEX messages_onboarding;
ALTER TABLE connections DROP COLUMN display_phone;
ALTER TABLE messages DROP COLUMN connection_phone_id;
ALTER TABLE messages DROP COLUMN connection_mode;
