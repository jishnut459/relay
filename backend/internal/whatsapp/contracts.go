package whatsapp

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Client interface {
	SendMessage(context.Context, tenancy.Scope, OutboundMessage) error
}

type OutboundMessage struct {
	To   string
	Body string
}
