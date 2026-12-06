// Command api runs the School Management System HTTP API.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"

	"github.com/sakifboss/School_Management_System/backend/internal/app"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/config"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/logger"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
)

func main() {
	// main only reports errors; all real work happens in run() so that
	// deferred cleanups execute before the process exits.
	if err := run(); err != nil {
		slog.Error("api stopped with error", "err", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	log := logger.New(cfg.AppEnv, cfg.LogLevel)

	// ctx is cancelled on Ctrl+C or SIGTERM (what Docker sends on stop).
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// Hosts without a release step (Render free) migrate here, before serving.
	if cfg.MigrateOnStart {
		if err := db.MigrateUp(cfg.DatabaseURL); err != nil {
			return err
		}
		log.Info("migrations applied")
	}

	pool, err := db.NewPool(ctx, cfg.DatabaseURL, cfg.DBMaxConns)
	if err != nil {
		return err
	}
	defer pool.Close()

	ready := map[string]server.Pinger{
		"postgres": server.PingFunc(pool.Ping),
	}
	// Redis is optional: nothing needs it yet, so a free host can leave it out.
	if cfg.RedisURL != "" {
		redisOpts, err := redis.ParseURL(cfg.RedisURL)
		if err != nil {
			return fmt.Errorf("parse redis url: %w", err)
		}
		rdb := redis.NewClient(redisOpts)
		defer func() { _ = rdb.Close() }()
		ready["redis"] = server.PingFunc(func(ctx context.Context) error { return rdb.Ping(ctx).Err() })
	}

	// ---- platform services shared by modules
	tokens, err := auth.NewTokenIssuer(cfg.JWTSecret, cfg.AccessTokenTTL)
	if err != nil {
		return fmt.Errorf("token issuer: %w", err)
	}
	hasher := auth.NewPasswordHasher(cfg.BcryptCost)

	// Uploaded files: in Postgres by default (Render's disk is wiped on
	// every deploy), or on the local disk with STORAGE_DRIVER=local.
	var store storage.Storage
	switch cfg.StorageDriver {
	case "db":
		store = storage.NewDB(pool)
	case "local":
		if store, err = storage.NewLocal(cfg.StorageDir); err != nil {
			return err
		}
	default:
		return fmt.Errorf("STORAGE_DRIVER must be db or local, got %q", cfg.StorageDriver)
	}
	// PDFs (marksheets, receipts) need headless Chrome; empty CHROME_URL
	// leaves renderer nil and the PDF endpoints answer 503.
	var renderer app.PDFRenderer
	if cfg.ChromeURL != "" {
		renderer = pdf.NewChrome(cfg.ChromeURL)
	}

	// ---- modules (wired in internal/app, shared with the end-to-end test)
	handler := app.NewRouter(app.Options{
		Pool:            pool,
		Logger:          log,
		Tokens:          tokens,
		Hasher:          hasher,
		Store:           store,
		PDF:             renderer,
		RefreshTTL:      cfg.RefreshTokenTTL,
		ResetTTL:        cfg.ResetTokenTTL,
		FrontendURL:     cfg.FrontendURL,
		FrontendOrigins: cfg.FrontendOrigins,
		CookieSecure:    cfg.CookieSecure,
		EnableDocs:      cfg.IsDev(),
		ReadyChecks:     ready,
	})

	srv := &http.Server{
		Addr:              cfg.HTTPAddr,
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      90 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	// ListenAndServe blocks, so it runs in its own goroutine. Its result is
	// sent on a buffered channel so the goroutine never leaks if nobody reads.
	errCh := make(chan error, 1)
	go func() {
		log.Info("api listening", "addr", cfg.HTTPAddr, "env", cfg.AppEnv, "docs", cfg.IsDev())
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- err
		}
		close(errCh)
	}()

	select {
	case err := <-errCh:
		if err != nil {
			return fmt.Errorf("http server: %w", err)
		}
	case <-ctx.Done():
		log.Info("shutdown signal received")
	}

	// Graceful shutdown: stop accepting new connections and give in-flight
	// requests up to ShutdownTimeout to finish.
	shutdownCtx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		return fmt.Errorf("graceful shutdown: %w", err)
	}
	log.Info("api stopped cleanly")
	return nil
}
