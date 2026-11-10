package inbox

import (
	"context"

	"github.com/jishnut459/whatsapp-saas/backend/internal/tenancy"
)

type Service interface {
	ListConversations(context.Context, tenancy.Scope) ([]Conversation, error)
}

type Conversation struct {
	ID string
}
