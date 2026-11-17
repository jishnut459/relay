CREATE TABLE quick_replies (
 id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
 workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
 name TEXT NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 120),
 body TEXT NOT NULL DEFAULT '' CHECK(octet_length(body)<=4096),
 media_id UUID,
 use_count BIGINT NOT NULL DEFAULT 0,
 created_by UUID REFERENCES users(id) ON DELETE SET NULL,
 created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 CHECK(length(btrim(body))>0 OR media_id IS NOT NULL),
 FOREIGN KEY(workspace_id,media_id) REFERENCES media(workspace_id,id)
);
CREATE UNIQUE INDEX quick_replies_name ON quick_replies(workspace_id,lower(name));
