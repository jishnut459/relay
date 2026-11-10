package main

import (
	"log"
	"net/http"
	"os"

	"github.com/jishnut459/whatsapp-saas/backend/internal/config"
	"github.com/jishnut459/whatsapp-saas/backend/internal/observability"
)

func main() {
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	logger := observability.NewLogger()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\"status\":\"ok\"}"))
	})
	logger.Info("API listening", "address", cfg.APIAddr, "database", observability.RedactDatabaseURL(cfg.DatabaseURL))
	if err := http.ListenAndServe(cfg.APIAddr, observability.WithRequestID(logger, mux)); err != nil {
		logger.Error("API stopped", "error", err)
	}
}
