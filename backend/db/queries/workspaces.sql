-- name: CreateWorkspace :one
INSERT INTO workspaces (id, name)
VALUES ($1, $2)
RETURNING *;

-- name: GetWorkspace :one
SELECT *
FROM workspaces
WHERE id = $1;

-- name: CreateWorkspaceMember :one
INSERT INTO workspace_members (id, workspace_id, email)
VALUES ($1, $2, $3)
RETURNING *;

-- name: ListWorkspaceMembers :many
SELECT *
FROM workspace_members
WHERE workspace_id = $1
ORDER BY created_at, id;
