package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/jishnut459/whatsapp-saas/backend/internal/config"
	"github.com/jishnut459/whatsapp-saas/backend/internal/identity"
	"github.com/jishnut459/whatsapp-saas/backend/internal/observability"
	"github.com/jishnut459/whatsapp-saas/backend/internal/support"
)

func main() {
	if err := config.LoadSecrets(); err != nil {
		log.Fatal(err)
	}
	cfg, err := config.Load(os.Getenv)
	if err != nil {
		log.Fatal(err)
	}
	pool, err := pgxpool.New(context.Background(), cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := pool.Ping(ctx); err != nil {
		log.Fatal(err)
	}

	logger := observability.NewLogger()
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, r *http.Request) {
		if pool.Ping(r.Context()) != nil {
			http.Error(w, "database unavailable", 503)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\"status\":\"ok\"}"))
	})
	auth := identity.NewHTTPHandler(identity.NewStore(pool))
	auth.Local = os.Getenv("APP_ENV") == "local" || os.Getenv("APP_ENV") == "test"
	auth.Origin = os.Getenv("APP_ORIGIN")
	if auth.Origin == "" {
		auth.Origin = "http://localhost:3000"
	}
	auth.SMTP = os.Getenv("SMTP_ADDR")
	auth.Register(mux)
	app, err := support.FromEnv(pool, auth)
	if err != nil {
		log.Fatal(err)
	}
	if err = app.Queue(ctx, true); err != nil {
		log.Fatal(err)
	}
	app.Register(mux)
	server := &http.Server{Addr: cfg.APIAddr, Handler: observability.WithRequestID(logger, identity.Protect(auth.Origin, mux)), ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second}
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
		_ = app.Jobs.Stop(shutdown)
	}()
	logger.Info("API listening", "address", cfg.APIAddr, "database", observability.RedactDatabaseURL(cfg.DatabaseURL))
	if err := server.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		logger.Error("API stopped", "error", err)
	}
}
