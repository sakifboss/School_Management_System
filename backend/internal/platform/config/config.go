// Package config loads application settings from environment variables.
package config

import (
	"fmt"
	"time"

	"github.com/caarlos0/env/v11"
	"github.com/joho/godotenv"
)

// Config holds every runtime setting. Values come only from env vars
// (CLAUDE.md rule 11); a local .env file is loaded for convenience in dev.
type Config struct {
	AppEnv   string `env:"APP_ENV" envDefault:"dev"`
	HTTPAddr string `env:"HTTP_ADDR" envDefault:":8080"`
	LogLevel string `env:"LOG_LEVEL" envDefault:"info"`

	DatabaseURL string `env:"DATABASE_URL,required"`
	DBMaxConns  int32  `env:"DB_MAX_CONNS" envDefault:"10"`

	RedisURL string `env:"REDIS_URL" envDefault:"redis://localhost:16379/0"`

	// Comma-separated exact origins allowed by CORS, e.g.
	// "http://localhost:5173,https://app.example.com".
	FrontendOrigins []string `env:"FRONTEND_ORIGINS" envSeparator:"," envDefault:"http://localhost:5173"`

	ShutdownTimeout time.Duration `env:"SHUTDOWN_TIMEOUT" envDefault:"15s"`
}

// IsDev reports whether the app runs in local development mode.
func (c Config) IsDev() bool { return c.AppEnv == "dev" }

// Load reads .env (if present) and parses env vars into a Config.
func Load() (Config, error) {
	// Ignore the error: in production there is no .env file and that is fine.
	_ = godotenv.Load()

	var cfg Config
	if err := env.Parse(&cfg); err != nil {
		// %w wraps the original error so callers can still inspect it
		// with errors.Is / errors.As.
		return Config{}, fmt.Errorf("parse config: %w", err)
	}
	return cfg, nil
}
