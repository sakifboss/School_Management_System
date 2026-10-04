package db_test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/db"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestMigrationsApplyAndHelpersExist(t *testing.T) {
	pool, url := testutil.Postgres(t)
	ctx := context.Background()

	var fn string
	err := pool.QueryRow(ctx, `SELECT proname FROM pg_proc WHERE proname = 'set_updated_at'`).Scan(&fn)
	require.NoError(t, err)
	require.Equal(t, "set_updated_at", fn)

	var ext string
	err = pool.QueryRow(ctx, `SELECT extname FROM pg_extension WHERE extname = 'citext'`).Scan(&ext)
	require.NoError(t, err)

	// Running migrations again must be a no-op, not an error.
	require.NoError(t, db.MigrateUp(url))
}

func TestNewPoolBadURL(t *testing.T) {
	_, err := db.NewPool(context.Background(), "not a url ::", 1)
	require.Error(t, err)
}
