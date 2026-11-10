package main

import (
	"log"
	"os"

	"github.com/jishnut459/whatsapp-saas/backend/internal/config"
	"github.com/jishnut459/whatsapp-saas/backend/internal/observability"
)

func main() {
	if _, err := config.Load(os.Getenv); err != nil {
		log.Fatal(err)
	}
	observability.NewLogger().Info("worker initialized")
}
