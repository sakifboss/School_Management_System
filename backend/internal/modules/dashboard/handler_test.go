package dashboard_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/dashboard"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestDashboardHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, dashboard.NewHandler(e.dash).Routes)
	s := e.newSchool(t)
	_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "Sports day"})
	require.NoError(t, err)

	uid := func(ctx context.Context) uuid.UUID { return pauth.FromContext(ctx).UserID }
	admin := api.AsRoles(s.id, uid(s.admin), []string{"school_admin"},
		dashboard.PermAdmin, staff.PermAllSections, notices.PermRead, notices.PermWrite, fees.PermRead, attendance.PermRead)
	teacher := api.AsRoles(s.id, uid(s.teacher), []string{"teacher"}, notices.PermRead, attendance.PermRead)
	accountant := api.AsRoles(s.id, uid(s.accountant), []string{"accountant"}, staff.PermAllSections, notices.PermRead, fees.PermRead)

	t.Run("permissions", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", "/api/v1/dashboard/admin", teacher, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/dashboard/admin", accountant, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/dashboard/accountant", teacher, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/dashboard/teacher", accountant, nil).Code)
		assert.Equal(t, 401, api.Do("GET", "/api/v1/dashboard/admin", "", nil).Code)
	})

	t.Run("admin", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/dashboard/admin", admin, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "2026-03-15", b["date"])
		assert.EqualValues(t, 4, b["active_students"])
		att := b["attendance_today"].(map[string]any)
		assert.EqualValues(t, 3, att["sections"])
		assert.Nil(t, att["percentage"], "nothing marked yet")
		f := b["fees"].(map[string]any)
		assert.Equal(t, "2026-03", f["month"])
		assert.Equal(t, map[string]any{}, f["collected_today"].(map[string]any)["by_method"])
		assert.Equal(t, []any{}, f["recent_payments"])
		assert.Len(t, b["notices"], 1)
	})

	t.Run("teacher", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/dashboard/teacher", teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "Karim", b["staff"].(map[string]any)["full_name"])
		secs := b["sections"].([]any)
		require.Len(t, secs, 1)
		sec := secs[0].(map[string]any)
		assert.Equal(t, true, sec["class_teacher"])
		assert.Equal(t, false, sec["attendance_marked"])
		assert.Equal(t, []any{}, b["subjects"])

		// Admin has attendance:read but no staff record.
		r = api.Do("GET", "/api/v1/dashboard/teacher", admin, nil)
		assert.Equal(t, 404, r.Code)
		assert.Equal(t, "not_staff", r.ErrCode())
	})

	t.Run("accountant", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/dashboard/accountant", accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		f := r.JSON()["fees"].(map[string]any)
		assert.EqualValues(t, 0, f["outstanding"].(map[string]any)["due_poisha"])
		assert.Len(t, r.JSON()["notices"], 1)
	})
}
