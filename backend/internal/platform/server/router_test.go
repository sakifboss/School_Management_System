package server_test

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	tcredis "github.com/testcontainers/testcontainers-go/modules/redis"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/server"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

var (
	up   = server.PingFunc(func(context.Context) error { return nil })
	down = server.PingFunc(func(context.Context) error { return errors.New("connection refused") })
)

func newRouter(docs bool, checks map[string]server.Pinger) http.Handler {
	return server.NewRouter(server.Deps{
		Logger:          slog.New(slog.NewTextHandler(io.Discard, nil)),
		FrontendOrigins: []string{"http://localhost:5173"},
		EnableDocs:      docs,
		ReadyChecks:     checks,
	})
}

func do(t *testing.T, h http.Handler, method, path string, hdr map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, nil)
	for k, v := range hdr {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestHealthz(t *testing.T) {
	w := do(t, newRouter(false, nil), "GET", "/healthz", nil)
	assert.Equal(t, 200, w.Code)
	assert.JSONEq(t, `{"status":"ok"}`, w.Body.String())
	assert.NotEmpty(t, w.Header().Get("Content-Type"))
}

func TestReadyz(t *testing.T) {
	t.Run("all up", func(t *testing.T) {
		w := do(t, newRouter(false, map[string]server.Pinger{"postgres": up, "redis": up}), "GET", "/readyz", nil)
		assert.Equal(t, 200, w.Code)
		assert.JSONEq(t, `{"status":"ok","checks":{"postgres":"up","redis":"up"}}`, w.Body.String())
	})
	t.Run("redis down", func(t *testing.T) {
		w := do(t, newRouter(false, map[string]server.Pinger{"postgres": up, "redis": down}), "GET", "/readyz", nil)
		assert.Equal(t, 503, w.Code)
		assert.JSONEq(t, `{"status":"unavailable","checks":{"postgres":"up","redis":"down"}}`, w.Body.String())
	})
}

// TestReadyzRealDependencies runs /readyz against real Postgres and Redis
// containers, proving the wiring in main.go actually works.
func TestReadyzRealDependencies(t *testing.T) {
	pool, _ := testutil.Postgres(t)

	testutil.EnsureDocker()
	ctx := context.Background()
	rc, err := tcredis.Run(ctx, "redis:7-alpine")
	require.NoError(t, err)
	t.Cleanup(func() { _ = rc.Terminate(ctx) })
	redisURL, err := rc.ConnectionString(ctx)
	require.NoError(t, err)
	opts, err := redis.ParseURL(redisURL)
	require.NoError(t, err)
	rdb := redis.NewClient(opts)
	t.Cleanup(func() { _ = rdb.Close() })

	h := newRouter(false, map[string]server.Pinger{
		"postgres": pool,
		"redis":    server.PingFunc(func(ctx context.Context) error { return rdb.Ping(ctx).Err() }),
	})
	w := do(t, h, "GET", "/readyz", nil)
	assert.Equal(t, 200, w.Code, w.Body.String())
}

func TestNotFoundUsesErrorEnvelope(t *testing.T) {
	w := do(t, newRouter(false, nil), "GET", "/nope", nil)
	assert.Equal(t, 404, w.Code)

	var body map[string]map[string]any
	require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
	assert.Equal(t, "not_found", body["error"]["code"])
}

func TestMethodNotAllowed(t *testing.T) {
	w := do(t, newRouter(false, nil), "POST", "/healthz", nil)
	assert.Equal(t, 405, w.Code)
}

func TestRequestIDHeaderIsAccepted(t *testing.T) {
	w := do(t, newRouter(false, nil), "GET", "/api/v1/ping", map[string]string{"X-Request-Id": "abc"})
	assert.Equal(t, 200, w.Code)
	assert.JSONEq(t, `{"message":"pong"}`, w.Body.String())
}

func TestCORS(t *testing.T) {
	h := newRouter(false, nil)

	t.Run("allowed origin gets credentials", func(t *testing.T) {
		w := do(t, h, "OPTIONS", "/api/v1/ping", map[string]string{
			"Origin":                        "http://localhost:5173",
			"Access-Control-Request-Method": "GET",
		})
		assert.Equal(t, "http://localhost:5173", w.Header().Get("Access-Control-Allow-Origin"))
		assert.Equal(t, "true", w.Header().Get("Access-Control-Allow-Credentials"))
	})

	t.Run("unknown origin is not echoed", func(t *testing.T) {
		w := do(t, h, "GET", "/api/v1/ping", map[string]string{"Origin": "https://evil.example"})
		assert.Empty(t, w.Header().Get("Access-Control-Allow-Origin"))
	})
}

func TestDocsOnlyInDev(t *testing.T) {
	assert.Equal(t, 404, do(t, newRouter(false, nil), "GET", "/docs", nil).Code)

	dev := newRouter(true, nil)
	assert.Equal(t, 200, do(t, dev, "GET", "/docs", nil).Code)
	spec := do(t, dev, "GET", "/docs/openapi.yaml", nil)
	assert.Equal(t, 200, spec.Code)
	assert.Contains(t, spec.Body.String(), "openapi: 3.1.0")
}
