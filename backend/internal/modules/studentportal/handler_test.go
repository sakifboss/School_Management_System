package studentportal_test

import (
	"bytes"
	"context"
	"net/http"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// The student panel and the students module's login/photo endpoints over
// HTTP, with the real router, Authenticate and RequirePermission.
func TestStudentPanelHTTP(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	api := testutil.NewAPI(t, func(r chi.Router, authn func(http.Handler) http.Handler) {
		studentportal.NewHandler(e.sp).Routes(r, authn)
		students.NewHandler(e.st).Routes(r, authn)
	})
	uid := func(ctx context.Context) uuid.UUID { return pauth.FromContext(ctx).UserID }
	asif := api.AsRoles(s.id, uid(s.asifCtx), []string{"student"}, studentPerms...)
	bina := api.AsRoles(s.id, uid(s.binaCtx), []string{"student"}, studentPerms...)
	teacher := api.AsRoles(s.id, uid(s.teacher), []string{"teacher"}, attendance.PermRead, students.PermRead)
	admin := api.AsRoles(s.id, uid(s.admin), []string{"school_admin"}, staff.PermAllSections, students.PermRead, students.PermWrite)

	t.Run("only the student role opens the student panel", func(t *testing.T) {
		for _, path := range []string{"/api/v1/student/me", "/api/v1/student/attendance", "/api/v1/student/routine", "/api/v1/student/dashboard"} {
			assert.Equal(t, 401, api.Do("GET", path, "", nil).Code, path)
			assert.Equal(t, 403, api.Do("GET", path, teacher, nil).Code, path)
			assert.Equal(t, 403, api.Do("GET", path, admin, nil).Code, path)
		}
		// A student can't use the office's student endpoints (no students:read / write).
		assert.Equal(t, 403, api.Do("GET", "/api/v1/students", asif, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/students/"+s.bina.ID.String(), asif, nil).Code)
		assert.Equal(t, 403, api.Do("PUT", "/api/v1/students/"+s.asif.ID.String()+"/photo", asif, nil).Code)
	})

	t.Run("me: own record only, whatever the caller tries", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/student/me", asif, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, s.asif.ID.String(), b["id"])
		assert.Equal(t, "Asif", b["full_name"])
		assert.Equal(t, false, b["has_photo"])
		assert.Equal(t, "2014-05-01", b["date_of_birth"])
		assert.NotContains(t, b, "birth_registration_no")
		enr := b["enrollment"].(map[string]any)
		assert.Equal(t, "Class 6", enr["class_name"])
		assert.EqualValues(t, 1, enr["roll"])
		g := b["guardians"].([]any)[0].(map[string]any)
		assert.Equal(t, "father", g["relation"])
		assert.Equal(t, "01711000001", g["phone"])

		// Query parameters can't point it at someone else.
		r = api.Do("GET", "/api/v1/student/me?id="+s.bina.ID.String(), asif, nil)
		assert.Equal(t, s.asif.ID.String(), r.JSON()["id"])
		assert.Equal(t, "Bina", api.Do("GET", "/api/v1/student/me", bina, nil).JSON()["full_name"])
	})

	t.Run("attendance, routine and dashboard shapes", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/student/attendance?month=2026-03", asif, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "2026-03", b["month"])
		assert.Equal(t, []any{}, b["days"])
		sum := b["summary"].(map[string]any)
		assert.Equal(t, "2026-03-01", sum["from"])
		assert.Equal(t, "2026-03-15", sum["to"])
		assert.Nil(t, sum["counts"].(map[string]any)["percentage"], "nothing marked")
		assert.Equal(t, "2026", b["academic_year_name"])

		r = api.Do("GET", "/api/v1/student/attendance?month=March", asif, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "month")

		r = api.Do("GET", "/api/v1/student/routine", asif, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b = r.JSON()
		assert.Equal(t, "Class 6 · A", b["name"])
		assert.Equal(t, "sun", b["today"])
		assert.Equal(t, []any{}, b["entries"])
		assert.Nil(t, b["next_class"])

		r = api.Do("GET", "/api/v1/student/dashboard", asif, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b = r.JSON()
		assert.Equal(t, "2026-03-15", b["date"])
		assert.Equal(t, "Asif", b["student"].(map[string]any)["full_name"])
		for _, k := range []string{"enrollment", "attendance_month", "attendance_year", "today_classes", "next_class", "notices", "upcoming_events"} {
			assert.Contains(t, b, k)
		}
	})

	t.Run("office: create a login, set a photo; the student and only they see it", func(t *testing.T) {
		chotu := s.chotu.ID.String()
		body := map[string]any{"email": "chotu@" + s.id.String() + ".test", "password": "Student@123"}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/students/"+chotu+"/account", teacher, body).Code)
		r := api.Do("POST", "/api/v1/students/"+chotu+"/account", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["has_login"])
		assert.Equal(t, "account_exists", api.Do("POST", "/api/v1/students/"+chotu+"/account", admin, body).ErrCode())
		assert.Equal(t, 422, api.Do("POST", "/api/v1/students/"+chotu+"/account", admin, map[string]any{"email": "x"}).Code)

		png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
		mp, ct := testutil.Multipart(t, nil, "file", "asif.png", png)
		r = api.DoRaw("PUT", "/api/v1/students/"+s.asif.ID.String()+"/photo", admin, ct, mp)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["has_photo"])

		photo := "/api/v1/students/" + s.asif.ID.String() + "/photo"
		r = api.Do("GET", photo, asif, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "image/png", r.Header().Get("Content-Type"))
		assert.Equal(t, png, r.Body.Bytes())
		assert.Equal(t, 200, api.Do("GET", photo, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", photo, bina, nil).Code, "a classmate gets 404, not 403")
		assert.Equal(t, 401, api.Do("GET", photo, "", nil).Code)
		assert.Equal(t, true, api.Do("GET", "/api/v1/student/me", asif, nil).JSON()["has_photo"])

		mp, ct = testutil.Multipart(t, nil, "file", "cv.pdf", []byte("%PDF-1.4 not an image"))
		r = api.DoRaw("PUT", photo, admin, ct, mp)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "file")

		r = api.Do("DELETE", photo, admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, false, r.JSON()["has_photo"])
		assert.Equal(t, "photo_not_found", api.Do("GET", photo, asif, nil).ErrCode())
	})
}
