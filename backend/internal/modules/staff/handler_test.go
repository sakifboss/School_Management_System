package staff_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestStaffHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, staff.NewHandler(e.sf).Routes)
	s, other := e.newSchool(t), e.newSchool(t)

	// The admin is a real user: creating logins writes audit rows whose
	// actor_id must reference an existing user.
	adminUser, err := e.auth.CreateUser(s.ctx, authmod.CreateUserInput{
		SchoolID: &s.id, Email: "admin@" + s.id.String()[:8] + ".test", Password: "Password@1", FullName: "Admin", Roles: []string{"school_admin"},
	})
	require.NoError(t, err)
	admin := api.AsUser(s.id, adminUser.ID, staff.PermRead, staff.PermWrite, staff.PermAllSections)
	reader := api.As(s.id, staff.PermRead)
	nobody := api.As(s.id)
	otherAdmin := api.As(other.id, staff.PermRead, staff.PermWrite)

	var karimID string

	t.Run("create, list, get, update", func(t *testing.T) {
		body := map[string]any{
			"employee_code": "T-001", "full_name": "Karim Hossain", "full_name_bn": "করিম হোসেন",
			"staff_type": "teacher", "designation": "Assistant Teacher", "gender": "male",
			"phone": "01700000001", "joining_date": "2020-01-15",
		}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/staff", reader, body).Code)

		r := api.Do("POST", "/api/v1/staff", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		got := r.JSON()
		karimID = got["id"].(string)
		assert.Equal(t, false, got["has_login"])
		assert.Equal(t, "2020-01-15", got["joining_date"])

		r = api.Do("POST", "/api/v1/staff", admin, body)
		assert.Equal(t, 409, r.Code)

		r = api.Do("POST", "/api/v1/staff", admin, map[string]any{"employee_code": "", "full_name": "x", "staff_type": "boss", "gender": "male"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "staff_type")
		assert.Contains(t, r.ErrDetails(), "employee_code")

		assert.Equal(t, 403, api.Do("GET", "/api/v1/staff", nobody, nil).Code)
		r = api.Do("GET", "/api/v1/staff?staff_type=teacher&q=karim", reader, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, 1.0, r.JSON()["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/staff?staff_type=wizard", reader, nil)
		assert.Equal(t, 422, r.Code)

		body["status"] = "on_leave"
		r = api.Do("PUT", "/api/v1/staff/"+karimID, admin, body)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "on_leave", r.JSON()["status"])
		body["status"] = "active"
		require.Equal(t, 200, api.Do("PUT", "/api/v1/staff/"+karimID, admin, body).Code)
	})

	t.Run("assignments and class teacher", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/teacher-assignments", admin, map[string]any{
			"staff_id": karimID, "section_id": s.c6A, "subject_id": s.math,
		})
		require.Equal(t, 201, r.Code, r.Body.String())
		a := r.JSON()
		assert.Equal(t, "Karim Hossain", a["staff_name"])
		assert.Equal(t, "Mathematics", a["subject_name"])
		assignmentID := a["id"].(string)

		r = api.Do("PUT", "/api/v1/teacher-assignments/sections/"+s.c9A.String(), admin, map[string]any{
			"items": []map[string]any{{"subject_id": s.science, "staff_id": karimID}, {"subject_id": s.math, "staff_id": nil}},
		})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Len(t, r.JSON()["data"], 1)

		r = api.Do("GET", "/api/v1/teacher-assignments?staff_id="+karimID, reader, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 2)

		r = api.Do("PUT", "/api/v1/class-teachers/"+s.c6A.String(), admin, map[string]any{"staff_id": karimID})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "Class 6", r.JSON()["class_name"])

		r = api.Do("GET", "/api/v1/class-teachers", reader, nil)
		assert.Len(t, r.JSON()["data"], 1)

		r = api.Do("GET", "/api/v1/staff/"+karimID, reader, nil)
		require.Equal(t, 200, r.Code)
		prof := r.JSON()
		assert.Len(t, prof["assignments"], 2)
		assert.Len(t, prof["class_teacher_of"], 1)

		r = api.Do("DELETE", "/api/v1/staff/"+karimID, admin, nil)
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "staff_has_assignments", r.ErrCode())

		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/teacher-assignments/"+assignmentID, admin, nil).Code)
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/class-teachers/"+s.c6A.String(), admin, nil).Code)
		assert.Equal(t, 404, api.Do("DELETE", "/api/v1/class-teachers/"+s.c6A.String(), admin, nil).Code)
	})

	t.Run("login account and /staff/me", func(t *testing.T) {
		email := "karim@" + s.id.String()[:8] + ".test"
		r := api.Do("POST", "/api/v1/staff/"+karimID+"/account", admin, map[string]any{"email": email, "password": "short"})
		assert.Equal(t, 422, r.Code)

		r = api.Do("POST", "/api/v1/staff/"+karimID+"/account", admin, map[string]any{"email": email, "password": "Teacher@123"})
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["has_login"])

		u, err := e.auth.FindUserByEmail(s.ctx, email)
		require.NoError(t, err)

		// /staff/me needs only a login, no staff permission.
		teacher := api.AsUser(s.id, u.ID, "students:read")
		r = api.Do("GET", "/api/v1/staff/me", teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, karimID, r.JSON()["id"])
		assert.Len(t, r.JSON()["assignments"], 1, "still teaches 9-A science")

		r = api.Do("GET", "/api/v1/staff/me", nobody, nil)
		assert.Equal(t, 404, r.Code)
		assert.Equal(t, "not_staff", r.ErrCode())

		r = api.Do("POST", "/api/v1/staff/"+karimID+"/account", admin, map[string]any{"email": "x@y.test", "password": "Teacher@123"})
		assert.Equal(t, "account_exists", r.ErrCode())
	})

	t.Run("other school sees 404", func(t *testing.T) {
		assert.Equal(t, 404, api.Do("GET", "/api/v1/staff/"+karimID, otherAdmin, nil).Code)
		assert.Equal(t, 404, api.Do("PUT", "/api/v1/staff/"+karimID, otherAdmin, map[string]any{
			"employee_code": "x", "full_name": "x", "staff_type": "teacher", "gender": "male",
		}).Code)
		r := api.Do("GET", "/api/v1/staff", otherAdmin, nil)
		assert.Equal(t, 0.0, r.JSON()["meta"].(map[string]any)["total"])
		r = api.Do("POST", "/api/v1/teacher-assignments", otherAdmin, map[string]any{
			"staff_id": karimID, "section_id": other.c6A, "subject_id": other.math,
		})
		assert.Equal(t, 422, r.Code)
	})

	t.Run("FindUserByEmail is tenant scoped", func(t *testing.T) {
		_, err := e.auth.FindUserByEmail(other.ctx, "karim@"+s.id.String()[:8]+".test")
		assert.Error(t, err)
	})
}
