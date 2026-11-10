// Package tenancy owns workspace-scoping contracts shared by all business modules.
package tenancy

import "errors"

var ErrMissingWorkspace = errors.New("workspace scope is required")

type Scope struct {
	WorkspaceID string
}

func NewScope(workspaceID string) (Scope, error) {
	if workspaceID == "" {
		return Scope{}, ErrMissingWorkspace
	}
	return Scope{WorkspaceID: workspaceID}, nil
}
