package campaigns

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Service interface {
	Queue(context.Context, tenancy.Scope, Message) error
}

type Message struct {
	Body string
}
