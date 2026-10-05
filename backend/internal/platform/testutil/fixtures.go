package testutil

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// CreateSchool inserts a bare school row and returns its ID. Module tests use
// it instead of the auth module so they don't depend on another module.
func CreateSchool(t *testing.T, pool *pgxpool.Pool, code string) uuid.UUID {
	t.Helper()
	id, err := uuid.NewV7()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(),
		`INSERT INTO schools (id, name, code) VALUES ($1, $2, $3)`, id, code+" school", code); err != nil {
		t.Fatalf("create school: %v", err)
	}
	return id
}

// SchoolCtx returns a context scoped to schoolID, as the auth middleware would.
func SchoolCtx(schoolID uuid.UUID) context.Context {
	return tenant.WithSchoolID(context.Background(), schoolID)
}

// SchoolIDFrom returns the school ID stored in a SchoolCtx context.
func SchoolIDFrom(ctx context.Context) uuid.UUID {
	id, err := tenant.SchoolID(ctx)
	if err != nil {
		panic("testutil: context has no school")
	}
	return id
}
