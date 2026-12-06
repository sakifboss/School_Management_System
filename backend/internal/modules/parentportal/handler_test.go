package parentportal_test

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
	"github.com/sakifboss/School_Management_System/backend/internal/modules/parentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// The Parents panel and the guardian login endpoint over HTTP, with the
// real router, Authenticate and RequirePermission.
func TestParentPanelHTTP(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	api := testutil.NewAPI(t, func(r chi.Router, authn func(http.Handler) http.Handler) {
		parentportal.NewHandler(e.pp).Routes(r, authn)
		studentportal.NewHandler(e.sp).Routes(r, authn)
		students.NewHandler(e.st).Routes(r, authn)
	})
	uid := func(ctx context.Context) uuid.UUID { return pauth.FromContext(ctx).UserID }
	jamal := api.AsRoles(s.id, uid(s.jamalCtx), []string{"guardian"}, guardianPerms...)
	rina := api.AsRoles(s.id, uid(s.rinaCtx), []string{"guardian"}, guardianPerms...)
	asif := api.AsRoles(s.id, uid(s.asifCtx), []string{"student"}, studentPerms...)
	teacher := api.AsRoles(s.id, uid(s.teacher), []string{"teacher"}, attendance.PermRead, students.PermRead)
	admin := api.AsRoles(s.id, uid(s.admin), []string{"school_admin"}, staff.PermAllSections, students.PermRead, students.PermWrite)
	chotu, bina := s.chotu.ID.String(), s.bina.ID.String()

	t.Run("only the guardian role opens the Parents panel", func(t *testing.T) {
		for _, path := range []string{"/api/v1/parent/me", "/api/v1/parent/dashboard", "/api/v1/parent/children/" + chotu,
			"/api/v1/parent/children/" + chotu + "/attendance", "/api/v1/parent/children/" + chotu + "/routine"} {
			assert.Equal(t, 401, api.Do("GET", path, "", nil).Code, path)
			for _, who := range []string{asif, teacher, admin} {
				assert.Equal(t, 403, api.Do("GET", path, who, nil).Code, path)
			}
		}
		// A parent can't use the student panel or the office's endpoints.
		assert.Equal(t, 403, api.Do("GET", "/api/v1/student/me", jamal, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/students/"+chotu, jamal, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/guardians/"+s.jamal.String(), jamal, nil).Code)
	})

	t.Run("me: the guardian and their children", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/parent/me", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "Jamal", b["full_name"])
		assert.Equal(t, "01711000001", b["phone"])
		assert.NotContains(t, b, "nid")
		kids := b["children"].([]any)
		require.Len(t, kids, 2)
		k := kids[1].(map[string]any)
		assert.Equal(t, "Chotu", k["full_name"])
		assert.Equal(t, "father", k["relation"])
		assert.Equal(t, "B", k["enrollment"].(map[string]any)["section_name"])
	})

	t.Run("a child id in the URL must be the guardian's own child", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/parent/children/"+chotu, jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "Chotu", r.JSON()["full_name"])
		assert.NotContains(t, r.JSON(), "birth_registration_no")

		for _, path := range []string{"/api/v1/parent/children/" + bina, "/api/v1/parent/children/" + bina + "/attendance",
			"/api/v1/parent/children/" + bina + "/routine", "/api/v1/parent/dashboard?student_id=" + bina,
			"/api/v1/parent/children/" + uuid.NewString()} {
			r := api.Do("GET", path, jamal, nil)
			assert.Equal(t, 404, r.Code, path)
			assert.Equal(t, "student_not_found", r.ErrCode(), path)
		}
		assert.Equal(t, 404, api.Do("GET", "/api/v1/parent/children/"+chotu, rina, nil).Code)
		assert.NotEqual(t, 200, api.Do("GET", "/api/v1/parent/children/not-a-uuid", jamal, nil).Code)
	})

	t.Run("attendance, routine and dashboard shapes", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/parent/children/"+chotu+"/attendance?month=2026-03", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "2026-03", r.JSON()["month"])
		r = api.Do("GET", "/api/v1/parent/children/"+chotu+"/attendance?month=03-2026", jamal, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "month")

		r = api.Do("GET", "/api/v1/parent/children/"+chotu+"/routine", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "Class 6 · B", r.JSON()["name"])

		r = api.Do("GET", "/api/v1/parent/dashboard", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "2026-03-15", b["date"])
		assert.Equal(t, "Jamal", b["guardian"].(map[string]any)["full_name"])
		assert.Len(t, b["children"], 2)
		assert.Equal(t, s.asif.ID.String(), b["student_id"], "first child by default")
		child := b["child"].(map[string]any)
		assert.Equal(t, "Asif", child["student"].(map[string]any)["full_name"])
		for _, k := range []string{"today_status", "attendance_month", "attendance_year", "today_classes", "next_class", "notices", "upcoming_events"} {
			assert.Contains(t, child, k)
		}

		r = api.Do("GET", "/api/v1/parent/dashboard?student_id="+chotu, jamal, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, chotu, r.JSON()["student_id"])
		r = api.Do("GET", "/api/v1/parent/dashboard?student_id=chotu", jamal, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "student_id")
	})

	t.Run("office: create a guardian login; the parent sees their child's photo only", func(t *testing.T) {
		g, err := e.st.Admit(s.ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: "Dolon", Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: "Dolon Sr", Phone: "01711000009"}, Relation: "father"}},
			Placement: students.Placement{ClassID: s.c6, SectionID: s.sixB, Roll: 2},
		})
		require.NoError(t, err)
		gid := g.Guardians[0].ID.String()
		body := map[string]any{"email": "dolon.sr@" + s.id.String() + ".test", "password": "Parent@123"}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/guardians/"+gid+"/account", teacher, body).Code)
		assert.Equal(t, false, api.Do("GET", "/api/v1/guardians/"+gid, admin, nil).JSON()["has_login"])
		r := api.Do("POST", "/api/v1/guardians/"+gid+"/account", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["has_login"])
		assert.Equal(t, "account_exists", api.Do("POST", "/api/v1/guardians/"+gid+"/account", admin, body).ErrCode())
		assert.Equal(t, 422, api.Do("POST", "/api/v1/guardians/"+gid+"/account", admin, map[string]any{"email": "x"}).Code)
		assert.Equal(t, "guardian_not_found", api.Do("POST", "/api/v1/guardians/"+uuid.NewString()+"/account", admin, body).ErrCode())

		png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
		for _, id := range []string{chotu, bina} {
			mp, ct := testutil.Multipart(t, nil, "file", "p.png", png)
			require.Equal(t, 200, api.DoRaw("PUT", "/api/v1/students/"+id+"/photo", admin, ct, mp).Code)
		}
		r = api.Do("GET", "/api/v1/students/"+chotu+"/photo", jamal, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, png, r.Body.Bytes())
		assert.Equal(t, 404, api.Do("GET", "/api/v1/students/"+bina+"/photo", jamal, nil).Code)
	})
}

// Results, fees and notices over HTTP: shapes, who may call, downloads.
func TestParentRecordsHTTP(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	rec := e.newRecords(t, s)
	api := testutil.NewAPI(t, func(r chi.Router, authn func(http.Handler) http.Handler) {
		parentportal.NewHandler(e.pp).Routes(r, authn)
	})
	uid := func(ctx context.Context) uuid.UUID { return pauth.FromContext(ctx).UserID }
	jamal := api.AsRoles(s.id, uid(s.jamalCtx), []string{"guardian"}, guardianPerms...)
	rina := api.AsRoles(s.id, uid(s.rinaCtx), []string{"guardian"}, guardianPerms...)
	asif := api.AsRoles(s.id, uid(s.asifCtx), []string{"student"}, studentPerms...)
	teacher := api.AsRoles(s.id, uid(s.teacher), []string{"teacher"}, attendance.PermRead, students.PermRead)
	child := "/api/v1/parent/children/" + s.asif.ID.String()

	t.Run("guardians only", func(t *testing.T) {
		for _, path := range []string{child + "/results", child + "/results/" + rec.halfYearly.String(), child + "/fees",
			"/api/v1/parent/notices", "/api/v1/parent/notices/" + rec.schoolWide.String()} {
			assert.Equal(t, 401, api.Do("GET", path, "", nil).Code, path)
			assert.Equal(t, 403, api.Do("GET", path, asif, nil).Code, path)
			assert.Equal(t, 403, api.Do("GET", path, teacher, nil).Code, path)
		}
	})

	t.Run("results and a marksheet", func(t *testing.T) {
		r := api.Do("GET", child+"/results", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "Class 6", b["enrollment"].(map[string]any)["class_name"])
		res := b["results"].([]any)
		require.Len(t, res, 1)
		assert.Equal(t, "5.00", res[0].(map[string]any)["gpa"])
		assert.Equal(t, "A+", res[0].(map[string]any)["letter_grade"])

		r = api.Do("GET", child+"/results/"+rec.halfYearly.String(), jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b = r.JSON()
		assert.Equal(t, "Half Yearly", b["exam_name"])
		assert.EqualValues(t, 1, b["merit_position"])
		assert.Len(t, b["subjects"], 1)

		assert.Equal(t, "result_not_found", api.Do("GET", child+"/results/"+rec.annual.String(), jamal, nil).ErrCode())
		assert.Equal(t, "student_not_found", api.Do("GET", child+"/results", rina, nil).ErrCode())
		assert.Equal(t, 404, api.Do("GET", child+"/results/not-a-uuid", jamal, nil).Code, "a bad id is not found")
		r = api.Do("GET", child+"/results/"+rec.halfYearly.String()+"/marksheet.pdf", jamal, nil)
		assert.Equal(t, 503, r.Code, "no PDF renderer in tests")
	})

	t.Run("fees statement and receipts", func(t *testing.T) {
		r := api.Do("GET", child+"/fees", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Equal(t, "2026-03-15", b["date"])
		assert.Equal(t, "Asif", b["student"].(map[string]any)["full_name"])
		assert.EqualValues(t, 240000, b["billed_poisha"])
		assert.EqualValues(t, 120000, b["due_poisha"])
		assert.EqualValues(t, 120000, b["overdue_poisha"])
		y := b["years"].([]any)[0].(map[string]any)
		assert.Equal(t, "2026", y["enrollment"].(map[string]any)["academic_year_name"])
		assert.EqualValues(t, 120000, y["paid_poisha"])
		assert.Len(t, y["invoices"], 2)

		assert.Equal(t, "student_not_found", api.Do("GET", child+"/fees", rina, nil).ErrCode())
		receipt := "/payments/" + rec.asifPayment.String() + "/receipt.pdf"
		assert.Equal(t, 503, api.Do("GET", child+receipt, jamal, nil).Code)
		assert.Equal(t, "payment_not_found",
			api.Do("GET", "/api/v1/parent/children/"+s.chotu.ID.String()+receipt, jamal, nil).ErrCode())
	})

	t.Run("notice board, a notice and its file", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/parent/notices?page_size=2", jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		b := r.JSON()
		assert.Len(t, b["data"], 2)
		assert.EqualValues(t, 3, b["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/parent/notices/"+rec.sixB.String(), jamal, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "6-B field trip", r.JSON()["title"])
		assert.Equal(t, "notice_not_found", api.Do("GET", "/api/v1/parent/notices/"+rec.sixB.String(), rina, nil).ErrCode())

		file := "/api/v1/parent/notices/" + rec.sixB.String() + "/attachments/" + rec.attachment.String()
		r = api.Do("GET", file, jamal, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
		assert.Contains(t, r.Header().Get("Content-Disposition"), "permission.pdf")
		assert.True(t, bytes.HasPrefix(r.Body.Bytes(), []byte("%PDF")))
		assert.Equal(t, 404, api.Do("GET", file, rina, nil).Code)
	})
}
