// Package testutil starts real dependencies (Postgres, Redis) in Docker for
// integration tests via testcontainers-go.
package testutil

import (
	"context"
	"os"
	"runtime"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/testcontainers/testcontainers-go"
	tcpostgres "github.com/testcontainers/testcontainers-go/modules/postgres"
	"github.com/testcontainers/testcontainers-go/wait"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
)

var dockerHostOnce sync.Once

// ensureDockerHost works around a flaky testcontainers-go provider lookup on
// Windows ("rootless Docker is not supported on Windows") by pointing it
// straight at Docker Desktop's named pipe. No effect on Linux/macOS or when
// DOCKER_HOST is already set.
func ensureDockerHost() {
	dockerHostOnce.Do(func() {
		if runtime.GOOS == "windows" && os.Getenv("DOCKER_HOST") == "" {
			_ = os.Setenv("DOCKER_HOST", "npipe:////./pipe/docker_engine")
		}
	})
}

// Postgres starts a throwaway PostgreSQL 16 container, applies every
// migration and returns a connected pool plus its URL. The container is
// removed automatically when the test finishes (t.Cleanup).
//
// Integration tests are skipped with `go test -short`.
func Postgres(t *testing.T) (*pgxpool.Pool, string) {
	t.Helper()
	if testing.Short() {
		t.Skip("skipping integration test in -short mode")
	}
	ensureDockerHost()
	ctx := context.Background()

	ctr, err := tcpostgres.Run(ctx, "postgres:16-alpine",
		tcpostgres.WithDatabase("school_test"),
		tcpostgres.WithUsername("test"),
		tcpostgres.WithPassword("test"),
		testcontainers.WithWaitStrategy(
			// Postgres logs this line twice: once for the init run, once for real.
			wait.ForLog("database system is ready to accept connections").
				WithOccurrence(2).WithStartupTimeout(60*time.Second),
		),
	)
	if err != nil {
		t.Fatalf("start postgres container: %v", err)
	}
	t.Cleanup(func() { _ = testcontainers.TerminateContainer(ctr) })

	url, err := ctr.ConnectionString(ctx, "sslmode=disable")
	if err != nil {
		t.Fatalf("postgres connection string: %v", err)
	}
	if err := db.MigrateUp(url); err != nil {
		t.Fatalf("apply migrations: %v", err)
	}
	pool, err := db.NewPool(ctx, url, 5)
	if err != nil {
		t.Fatalf("connect postgres: %v", err)
	}
	t.Cleanup(pool.Close)
	return pool, url
}

// EnsureDocker applies the same Windows workaround for tests that start
// other containers (e.g. Redis) directly.
func EnsureDocker() { ensureDockerHost() }
