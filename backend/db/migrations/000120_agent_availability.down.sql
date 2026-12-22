UPDATE workspace_members SET available=NOT coalesce(offline_until>now(),false);
DROP FUNCTION member_available(UUID,UUID,TIMESTAMPTZ);
ALTER TABLE workspace_members DROP COLUMN work_hours, DROP COLUMN offline_until;
ALTER TABLE invitations DROP COLUMN work_hours;
