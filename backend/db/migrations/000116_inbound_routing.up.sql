CREATE TABLE team_routing (
 workspace_id UUID NOT NULL,
 team_id UUID NOT NULL,
 settings JSONB NOT NULL,
 cursor_user_id UUID,
 PRIMARY KEY(workspace_id,team_id),
 FOREIGN KEY(workspace_id,team_id) REFERENCES teams(workspace_id,id) ON DELETE CASCADE
);

CREATE TABLE conversation_routing (
 workspace_id UUID NOT NULL,
 conversation_id UUID NOT NULL,
 cycle_id UUID NOT NULL,
 tried UUID[] NOT NULL CHECK (cardinality(tried) > 0),
 PRIMARY KEY(workspace_id,conversation_id),
 FOREIGN KEY(workspace_id,conversation_id) REFERENCES conversations(workspace_id,id) ON DELETE CASCADE
);

CREATE INDEX conversations_open_assignee ON conversations(workspace_id,assigned_to)
 WHERE status='open' AND assigned_to IS NOT NULL;
