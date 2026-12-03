package main

import (
	"context"
	"github.com/jackc/pgx/v5/pgxpool"
	"log"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jishnut459/whatsapp-saas/backend/internal/config"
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
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	pool, err := pgxpool.New(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatal(err)
	}
	defer pool.Close()
	app, err := support.FromEnv(pool, nil)
	if err != nil {
		log.Fatal(err)
	}
	if err = app.Queue(ctx, true); err != nil {
		log.Fatal(err)
	}
	log.Print("worker ready")
	<-ctx.Done()
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	_ = app.Jobs.Stop(shutdown)
}
