-- Open alerts and failure codes are lost. Messages keep their state.
ALTER TABLE delivery_events DROP COLUMN error_code;
DROP TABLE payment_alerts;
