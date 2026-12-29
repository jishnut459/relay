-- A paid extra, so it is off for every workspace until an operator turns it on.
ALTER TABLE workspaces ADD COLUMN proofread BOOLEAN NOT NULL DEFAULT false;
