package server

import (
	"context"
	"net/http"
	"time"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Pinger is anything that can report whether it is reachable.
// Both *pgxpool.Pool and our redis adapter satisfy it. Depending on a tiny
// interface (instead of concrete types) lets tests pass fakes easily.
type Pinger interface {
	Ping(ctx context.Context) error
}

// PingFunc adapts a plain function to the Pinger interface.
type PingFunc func(ctx context.Context) error

func (f PingFunc) Ping(ctx context.Context) error { return f(ctx) }

type healthResponse struct {
	Status string            `json:"status"`
	Checks map[string]string `json:"checks,omitempty"`
}

// healthz is the liveness probe: the process is up and serving HTTP.
// It never touches dependencies, so a DB outage won't restart the container.
func healthz(w http.ResponseWriter, _ *http.Request) {
	httpx.JSON(w, http.StatusOK, healthResponse{Status: "ok"})
}

// readyz is the readiness probe: every dependency must answer a ping.
func readyz(deps map[string]Pinger) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
		defer cancel()

		checks := make(map[string]string, len(deps))
		ok := true
		for name, p := range deps {
			if err := p.Ping(ctx); err != nil {
				checks[name] = "down"
				ok = false
				continue
			}
			checks[name] = "up"
		}

		if !ok {
			httpx.JSON(w, http.StatusServiceUnavailable, healthResponse{Status: "unavailable", Checks: checks})
			return
		}
		httpx.JSON(w, http.StatusOK, healthResponse{Status: "ok", Checks: checks})
	}
}
