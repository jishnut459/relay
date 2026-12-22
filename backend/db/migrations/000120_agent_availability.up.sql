ALTER TABLE workspace_members ADD COLUMN work_hours JSONB, ADD COLUMN offline_until TIMESTAMPTZ;
ALTER TABLE invitations ADD COLUMN work_hours JSONB;
UPDATE workspace_members SET work_hours=(SELECT jsonb_agg(jsonb_build_object('day',d,'start',540,'end',1080)) FROM generate_series(1,6) d) WHERE role='agent';
UPDATE invitations SET work_hours=(SELECT jsonb_agg(jsonb_build_object('day',d,'start',540,'end',1080)) FROM generate_series(1,6) d) WHERE role='agent';
UPDATE workspace_members SET offline_until='infinity' WHERE NOT available;

-- One rule for routing, the inbox and the member list: online means inside
-- working hours (NULL is always) and not switched offline.
CREATE FUNCTION member_available(w UUID, u UUID, at TIMESTAMPTZ) RETURNS BOOLEAN LANGUAGE plpgsql STABLE AS $$
DECLARE hours JSONB; until_at TIMESTAMPTZ; tz TEXT; wall TIMESTAMP; minute INT;
BEGIN
 SELECT m.work_hours, m.offline_until, coalesce(nullif(s.profile->>'timezone',''),'UTC') INTO hours, until_at, tz
 FROM workspace_members m JOIN workspaces s ON s.id=m.workspace_id WHERE m.workspace_id=w AND m.user_id=u;
 IF NOT FOUND OR coalesce(until_at>at,false) THEN RETURN false; END IF;
 IF hours IS NULL THEN RETURN true; END IF;
 BEGIN wall := at AT TIME ZONE tz; EXCEPTION WHEN invalid_parameter_value THEN wall := at AT TIME ZONE 'UTC'; END;
 minute := extract(hour FROM wall)::int*60+extract(minute FROM wall)::int;
 RETURN EXISTS(SELECT 1 FROM jsonb_to_recordset(hours) AS h("day" INT,"start" INT,"end" INT)
  WHERE h."day"=extract(dow FROM wall)::int AND h."start"<=minute AND minute<h."end");
END $$;
