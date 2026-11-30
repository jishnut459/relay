DROP TRIGGER agent_report_messages ON messages;
DROP FUNCTION capture_agent_message_events();
ALTER TABLE messages DROP COLUMN report_sender_id;
DROP TRIGGER agent_report_conversations ON conversations;
DROP FUNCTION capture_agent_conversation_events();
DROP TABLE agent_activity_intervals, agent_activity_sessions, agent_report_events, agent_reporting_start;
