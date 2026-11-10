package billing

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Service interface {
	CurrentSubscription(context.Context, tenancy.Scope) (Subscription, error)
}

type Subscription struct {
	Plan string
}
