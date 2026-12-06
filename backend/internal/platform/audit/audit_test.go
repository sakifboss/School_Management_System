package audit_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestRecord(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	ctx := context.Background()
	entityID := uuid.New()

	err := audit.Record(ctx, pool, audit.Entry{
		Action: "update", Entity: "marks", EntityID: &entityID,
		Before: map[string]int{"cq": 40}, After: map[string]int{"cq": 45},
	})
	require.NoError(t, err)

	var action, entity string
	var before, after map[string]int
	err = pool.QueryRow(ctx,
		`SELECT action, entity, before, after FROM audit_logs WHERE entity_id = $1`, entityID,
	).Scan(&action, &entity, &before, &after)
	require.NoError(t, err)
	assert.Equal(t, "update", action)
	assert.Equal(t, "marks", entity)
	assert.Equal(t, 40, before["cq"])
	assert.Equal(t, 45, after["cq"])

	t.Run("nil before is stored as SQL NULL", func(t *testing.T) {
		id := uuid.New()
		require.NoError(t, audit.Record(ctx, pool, audit.Entry{Action: "create", Entity: "x", EntityID: &id, After: 1}))
		var isNull bool
		require.NoError(t, pool.QueryRow(ctx, `SELECT before IS NULL FROM audit_logs WHERE entity_id = $1`, id).Scan(&isNull))
		assert.True(t, isNull)
	})

	t.Run("the system principal (uuid.Nil) records no actor", func(t *testing.T) {
		id, sid := uuid.New(), testutil.CreateSchool(t, pool, "au"+uuid.NewString()[:8])
		sys := pauth.WithPrincipal(testutil.SchoolCtx(sid), &pauth.Principal{SchoolID: &sid})
		require.NoError(t, audit.Record(sys, pool, audit.Entry{Action: "create", Entity: "x", EntityID: &id}))
		var actor *uuid.UUID
		var school uuid.UUID
		require.NoError(t, pool.QueryRow(ctx, `SELECT actor_id, school_id FROM audit_logs WHERE entity_id = $1`, id).Scan(&actor, &school))
		assert.Nil(t, actor)
		assert.Equal(t, sid, school)
	})

	t.Run("action and entity are required", func(t *testing.T) {
		require.Error(t, audit.Record(ctx, pool, audit.Entry{Entity: "x"}))
	})

	t.Run("rows are append-only", func(t *testing.T) {
		_, err := pool.Exec(ctx, `UPDATE audit_logs SET action = 'tampered'`)
		require.ErrorContains(t, err, "append-only")
		_, err = pool.Exec(ctx, `DELETE FROM audit_logs`)
		require.ErrorContains(t, err, "append-only")
	})
}
