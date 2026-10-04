// Command seed loads demo data for local development and manual testing.
// Phase 0 only checks the connection; each later phase adds its own seed data.
package main

import (
	"context"
	"log/slog"
	"os"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/config"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/logger"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		slog.Error("load config", "err", err)
		os.Exit(1)
	}
	log := logger.New(cfg.AppEnv, cfg.LogLevel)

	ctx := context.Background()
	pool, err := db.NewPool(ctx, cfg.DatabaseURL, 2)
	if err != nil {
		log.Error("connect database", "err", err)
		os.Exit(1)
	}
	defer pool.Close()

	log.Info("seed: nothing to seed yet (Phase 0)")
}
