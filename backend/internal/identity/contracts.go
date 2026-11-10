package identity

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Principal struct {
	UserID string
}

type Service interface {
	Authenticate(context.Context, tenancy.Scope, string) (Principal, error)
}
