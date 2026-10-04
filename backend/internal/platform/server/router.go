// Package server wires the HTTP router: global middleware, health checks,
// API docs and (from Phase 1 on) every module's routes.
package server

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/go-chi/cors"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Note: chi's RealIP middleware is intentionally not used; it trusts
// X-Forwarded-For from anyone. Trusted-proxy handling comes with deployment.

// Deps is everything the router needs. Modules will be added here as
// later phases introduce them.
type Deps struct {
	Logger          *slog.Logger
	FrontendOrigins []string
	EnableDocs      bool
	ReadyChecks     map[string]Pinger
	// APIRoutes register module routes under /api/v1, one func per module.
	APIRoutes []func(chi.Router)
}

// NewRouter builds the root http.Handler.
func NewRouter(d Deps) http.Handler {
	r := chi.NewRouter()

	// Order matters: RequestID first so every later log line has the ID,
	// then logging, then panic recovery closest to the handlers.
	r.Use(middleware.RequestID)
	r.Use(httpx.WithRequestMeta)
	r.Use(httpx.RequestLogger(d.Logger))
	r.Use(httpx.Recoverer)
	r.Use(cors.Handler(cors.Options{
		// Exact origins only: browsers reject "*" together with credentials.
		AllowedOrigins:   d.FrontendOrigins,
		AllowedMethods:   []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowedHeaders:   []string{"Accept", "Authorization", "Content-Type", "X-Request-Id"},
		ExposedHeaders:   []string{"Content-Disposition", "X-Request-Id"},
		AllowCredentials: true,
		MaxAge:           300,
	}))
	r.Use(middleware.Timeout(60 * time.Second))

	r.NotFound(httpx.NotFound)
	r.MethodNotAllowed(httpx.MethodNotAllowed)

	r.Get("/healthz", healthz)
	r.Get("/readyz", readyz(d.ReadyChecks))

	if d.EnableDocs {
		r.Get("/docs", docsPage)
		r.Get("/docs/openapi.yaml", docsSpec)
	}

	// Versioned API: every module mounts its routes here.
	r.Route("/api/v1", func(api chi.Router) {
		api.Get("/ping", func(w http.ResponseWriter, _ *http.Request) {
			httpx.JSON(w, http.StatusOK, map[string]string{"message": "pong"})
		})
		for _, register := range d.APIRoutes {
			register(api)
		}
	})

	return r
}
