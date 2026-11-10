package automation

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Service interface {
	Evaluate(context.Context, tenancy.Scope, Event) error
}

type Event struct {
	Name string
}
