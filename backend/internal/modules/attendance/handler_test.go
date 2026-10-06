package attendance_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestAttendanceHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, attendance.NewHandler(e.att).Routes)
	s := e.newSchool(t)

	teacher := api.AsUser(s.id, s.teacherID, attendance.PermRead, attendance.PermWrite, "students:read")
	admin := api.AsUser(s.id, s.adminID, attendance.PermRead, attendance.PermWrite, attendance.PermEditPast, staff.PermAllSections, "students:read")
	reader := api.As(s.id, attendance.PermRead, staff.PermAllSections) // its own user: AsUser with adminID would overwrite the admin's permissions
	nobody := api.As(s.id)
	sixA := "/api/v1/attendance/sections/" + s.sixA.String()

	t.Run("register defaults to today", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", sixA, nobody, nil).Code)
		r := api.Do("GET", sixA, teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.JSON()
		assert.Equal(t, "2026-03-10", body["date"])
		assert.Equal(t, true, body["editable"])
		assert.Equal(t, 3.0, body["unmarked"])
		assert.Len(t, body["entries"], 3)
		assert.Nil(t, body["summary"].(map[string]any)["percentage"], "nothing marked yet")
	})

	t.Run("mark the section", func(t *testing.T) {
		body := map[string]any{"records": []map[string]any{
			{"enrollment_id": s.a1, "status": "present"},
			{"enrollment_id": s.a2, "status": "absent", "remarks": "fever"},
			{"enrollment_id": s.a3, "status": "late"},
		}}
		assert.Equal(t, 403, api.Do("PUT", sixA, reader, body).Code, "read-only users can't mark")

		r := api.Do("PUT", sixA, teacher, body)
		require.Equal(t, 200, r.Code, r.Body.String())
		sum := r.JSON()["summary"].(map[string]any)
		assert.Equal(t, 1.0, sum["present"])
		assert.Equal(t, 1.0, sum["absent"])
		assert.Equal(t, 1.0, sum["late"])
		assert.InDelta(t, 66.67, sum["percentage"], 1e-9)

		r = api.Do("PUT", sixA, teacher, map[string]any{"records": []map[string]any{{"enrollment_id": s.a1, "status": "napping"}}})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "records[0].status")

		r = api.Do("PUT", sixA, teacher, map[string]any{"date": "2026-03-09", "records": []map[string]any{{"enrollment_id": s.a1, "status": "present"}}})
		assert.Equal(t, 403, r.Code)
		assert.Equal(t, "past_edit_forbidden", r.ErrCode())

		r = api.Do("PUT", sixA, admin, map[string]any{"date": "2026-03-09", "records": []map[string]any{{"enrollment_id": s.a1, "status": "present"}}})
		assert.Equal(t, 200, r.Code, r.Body.String())

		r = api.Do("PUT", "/api/v1/attendance/sections/"+s.sixB.String(), teacher, map[string]any{"records": []map[string]any{{"enrollment_id": s.b1, "status": "present"}}})
		assert.Equal(t, "section_not_assigned", r.ErrCode())
	})

	t.Run("reports", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/attendance/reports/daily", admin, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.JSON()
		assert.Len(t, body["data"], 2)
		assert.Equal(t, 3.0, body["total"].(map[string]any)["marked"])

		r = api.Do("GET", "/api/v1/attendance/reports/daily?date=10-03-2026", admin, nil)
		assert.Equal(t, 422, r.Code)

		r = api.Do("GET", "/api/v1/attendance/reports/monthly?section_id="+s.sixA.String()+"&month=2026-03", teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		rows := r.JSON()["data"].([]any)
		require.Len(t, rows, 3)
		assert.Equal(t, 2.0, rows[0].(map[string]any)["present"], "today + yesterday")

		r = api.Do("GET", "/api/v1/attendance/reports/monthly?section_id="+s.sixA.String()+"&month=2026-03&format=csv", teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Contains(t, r.Header().Get("Content-Type"), "text/csv")
		assert.Contains(t, r.Header().Get("Content-Disposition"), "attendance-class-6-a-2026-03.csv")
		lines := strings.Split(strings.TrimSpace(strings.TrimPrefix(r.Body.String(), "\xEF\xBB\xBF")), "\n")
		require.Len(t, lines, 4, "header + 3 students")
		assert.True(t, strings.HasPrefix(lines[0], "roll,student_code,name"))
		assert.True(t, strings.HasSuffix(strings.TrimSpace(lines[1]), ",100.00"))

		r = api.Do("GET", "/api/v1/attendance/reports/monthly?month=2026-3", teacher, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "section_id")
		assert.Contains(t, r.ErrDetails(), "month")
	})

	t.Run("student history", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/attendance/enrollments/"+s.a2.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.JSON()
		assert.Equal(t, "2026-03-01", body["from"])
		assert.Equal(t, "2026-03-10", body["to"])
		days := body["days"].([]any)
		require.Len(t, days, 1)
		assert.Equal(t, "fever", days[0].(map[string]any)["remarks"])

		assert.Equal(t, 404, api.Do("GET", "/api/v1/attendance/enrollments/"+s.b1.String(), teacher, nil).Code)
	})
}
