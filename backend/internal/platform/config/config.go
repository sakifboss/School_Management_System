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
	// MigrateOnStart applies the embedded migrations before serving (hosts
	// without a separate release step, e.g. Render free).
	MigrateOnStart bool `env:"MIGRATE_ON_START" envDefault:"false"`

	RedisURL string `env:"REDIS_URL"` // empty: no Redis (nothing needs it yet; /readyz skips it)

	// Comma-separated exact origins allowed by CORS, e.g.
	// "http://localhost:15173,https://app.example.com".
	FrontendOrigins []string `env:"FRONTEND_ORIGINS" envSeparator:"," envDefault:"http://localhost:15173"`

	ShutdownTimeout time.Duration `env:"SHUTDOWN_TIMEOUT" envDefault:"15s"`

	// Auth. JWT_SECRET must be a long random string (>= 32 chars).
	JWTSecret       string        `env:"JWT_SECRET,required"`
	AccessTokenTTL  time.Duration `env:"ACCESS_TOKEN_TTL" envDefault:"15m"`
	RefreshTokenTTL time.Duration `env:"REFRESH_TOKEN_TTL" envDefault:"720h"`
	ResetTokenTTL   time.Duration `env:"RESET_TOKEN_TTL" envDefault:"30m"`
	BcryptCost      int           `env:"BCRYPT_COST" envDefault:"12"`
	// CookieSecure marks the refresh cookie Secure (HTTPS only). Keep true in
	// production; set false locally so HTTP tools like Thunder Client work.
	CookieSecure bool `env:"COOKIE_SECURE" envDefault:"true"`

	// ChromeURL is the DevTools endpoint of headless Chrome used for PDFs
	// (docker-compose service headless-shell). Empty disables PDF endpoints.
	ChromeURL string `env:"CHROME_URL"` // empty: PDFs answer 503 pdf_unavailable

	// StorageDriver picks where uploaded files are kept: "db" (Postgres,
	// table stored_files; survives redeploys on hosts without a lasting
	// disk) or "local" (the StorageDir folder).
	StorageDriver string `env:"STORAGE_DRIVER" envDefault:"db"`
	// StorageDir is where uploaded files are kept with STORAGE_DRIVER=local.
	StorageDir string `env:"STORAGE_DIR" envDefault:"storage"`

	// FrontendURL is used to build links in emails/SMS (e.g. password reset).
	FrontendURL string `env:"FRONTEND_URL" envDefault:"http://localhost:15173"`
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
