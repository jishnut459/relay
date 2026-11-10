package tenancy

import (
	"errors"
	"testing"
)

func TestNewScopeRejectsMissingWorkspace(t *testing.T) {
	_, err := NewScope("")
	if !errors.Is(err, ErrMissingWorkspace) {
		t.Fatalf("NewScope() error = %v, want %v", err, ErrMissingWorkspace)
	}
}

func TestScopesKeepWorkspacesDistinct(t *testing.T) {
	first, err := NewScope("workspace-a")
	if err != nil {
		t.Fatal(err)
	}
	second, err := NewScope("workspace-b")
	if err != nil {
		t.Fatal(err)
	}
	if first.WorkspaceID == second.WorkspaceID {
		t.Fatal("workspace scopes must remain distinct")
	}
}
