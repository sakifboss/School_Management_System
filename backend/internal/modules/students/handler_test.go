package students_test

import (
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestStudentsHTTP(t *testing.T) {
	e := newEnv(t)
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)
	h := students.NewHandler(students.NewService(e.pool, e.ac, store))
	api := testutil.NewAPI(t, h.Routes)

	s := e.newSchool(t)
	other := e.newSchool(t)
	schoolID := testutil.SchoolIDFrom(s.ctx)
	// Real users: admissions and deletions are audited (audit_logs.actor_id).
	admin := api.AsUser(schoolID, testutil.CreateUser(t, e.pool, schoolID, "Admin"), students.PermRead, students.PermWrite)
	teacher := api.As(schoolID, students.PermRead)
	otherID := testutil.SchoolIDFrom(other.ctx)
	otherAdmin := api.AsUser(otherID, testutil.CreateUser(t, e.pool, otherID, "Other admin"), students.PermRead, students.PermWrite)

	admission := map[string]any{
		"student": map[string]any{
			"full_name": "Nusrat Jahan", "full_name_bn": "নুসরাত জাহান", "gender": "female",
			"date_of_birth": "2014-05-20", "blood_group": "A+",
		},
		"guardians": []map[string]any{{
			"guardian": map[string]any{"full_name": "Abdul Karim", "phone": "01755000001"},
			"relation": "father",
		}},
		"enrollment": map[string]any{"class_id": s.c6.ID, "section_id": s.c6A, "roll": 1},
	}

	var studentID, enrollmentID, guardianID string

	t.Run("admission", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/students/admissions", teacher, admission)
		assert.Equal(t, 403, r.Code)

		r = api.Do("POST", "/api/v1/students/admissions", admin, admission)
		require.Equal(t, 201, r.Code, r.Body.String())
		body := r.JSON()
		studentID = body["id"].(string)
		assert.Equal(t, "20260001", body["student_code"])
		assert.Equal(t, "2014-05-20", body["date_of_birth"])
		g := body["guardians"].([]any)[0].(map[string]any)
		guardianID = g["id"].(string)
		assert.Equal(t, true, g["is_primary"])
		en := body["enrollments"].([]any)[0].(map[string]any)
		enrollmentID = en["id"].(string)
		assert.Equal(t, "Class 6", en["class_name"])
		assert.Equal(t, "A", en["section_name"])
		assert.Equal(t, "2026", en["academic_year_name"])
		assert.Empty(t, body["documents"])
	})

	t.Run("admission validation errors point at fields", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/students/admissions", admin, map[string]any{
			"student":    map[string]any{"full_name": "", "gender": "x"},
			"guardians":  []map[string]any{},
			"enrollment": map[string]any{"class_id": "nope", "section_id": s.c6A, "roll": 0},
		})
		assert.Equal(t, 422, r.Code)
		d := r.ErrDetails()
		for _, f := range []string{"student.full_name", "student.gender", "guardians", "enrollment.class_id", "enrollment.roll"} {
			assert.Contains(t, d, f)
		}

		// Same roll again -> 409 roll_taken
		dup := map[string]any{
			"student":    map[string]any{"full_name": "Dup", "gender": "male"},
			"guardians":  []map[string]any{{"guardian_id": guardianID, "relation": "father"}},
			"enrollment": map[string]any{"class_id": s.c6.ID, "section_id": s.c6A, "roll": 1},
		}
		r = api.Do("POST", "/api/v1/students/admissions", admin, dup)
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "roll_taken", r.ErrCode())
	})

	t.Run("list and profile", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/students?section_id="+s.c6A.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.JSON()
		data := body["data"].([]any)
		require.Len(t, data, 1)
		row := data[0].(map[string]any)
		assert.Equal(t, "Nusrat Jahan", row["full_name"])
		assert.Equal(t, 1.0, row["enrollment"].(map[string]any)["roll"])
		assert.Equal(t, 1.0, body["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/students?class_id=bad", teacher, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "class_id")

		r = api.Do("GET", "/api/v1/students/"+studentID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "নুসরাত জাহান", r.JSON()["full_name_bn"])

		r = api.Do("PUT", "/api/v1/students/"+studentID, admin, map[string]any{"full_name": "Nusrat J.", "gender": "female", "status": "active"})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "Nusrat J.", r.JSON()["full_name"])
	})

	t.Run("guardians", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/students/"+studentID+"/guardians", admin, map[string]any{
			"guardian": map[string]any{"full_name": "Shirin Akter", "phone": "01755000002"},
			"relation": "mother", "is_primary": true,
		})
		require.Equal(t, 201, r.Code, r.Body.String())
		list := r.JSON()["data"].([]any)
		require.Len(t, list, 2)
		assert.Equal(t, "Shirin Akter", list[0].(map[string]any)["full_name"])

		r = api.Do("PUT", "/api/v1/students/"+studentID+"/guardians/"+guardianID+"/primary", admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, guardianID, r.JSON()["data"].([]any)[0].(map[string]any)["id"])

		r = api.Do("GET", "/api/v1/guardians?q=0175500000", teacher, nil)
		assert.Equal(t, 2.0, r.JSON()["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/guardians/"+guardianID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["students"], 1)

		r = api.Do("PUT", "/api/v1/guardians/"+guardianID, admin, map[string]any{"full_name": "Abdul Karim", "phone": "01755000002"})
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "guardian_phone_taken", r.ErrCode())
	})

	t.Run("enrollment placement and promotion", func(t *testing.T) {
		r := api.Do("PUT", "/api/v1/enrollments/"+enrollmentID, admin, map[string]any{"section_id": s.c6B, "roll": 9})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "B", r.JSON()["section_name"])

		r = api.Do("POST", "/api/v1/enrollments/promote", admin, map[string]any{
			"to_academic_year_id": s.y2027.ID, "to_section_id": s.c7A, "roll_mode": "keep",
			"items": []map[string]any{{"enrollment_id": enrollmentID}},
		})
		require.Equal(t, 201, r.Code, r.Body.String())
		got := r.JSON()["data"].([]any)[0].(map[string]any)
		assert.Equal(t, "Class 7", got["class_name"])
		assert.Equal(t, 9.0, got["roll"])
		assert.Equal(t, enrollmentID, got["promoted_from_id"])

		r = api.Do("GET", "/api/v1/enrollments/"+enrollmentID, teacher, nil)
		assert.Equal(t, "promoted", r.JSON()["status"])

		r = api.Do("POST", "/api/v1/enrollments/promote", admin, map[string]any{
			"to_academic_year_id": s.y2027.ID, "to_section_id": s.c7A, "roll_mode": "magic", "items": []map[string]any{},
		})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "roll_mode")
		assert.Contains(t, r.ErrDetails(), "items")
	})

	t.Run("documents", func(t *testing.T) {
		pdf := []byte("%PDF-1.4\n%fake test pdf\n")
		body, ct := testutil.Multipart(t, map[string]string{"kind": "birth_certificate"}, "file", "জন্ম সনদ.pdf", pdf)
		r := api.DoRaw("POST", "/api/v1/students/"+studentID+"/documents", admin, ct, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		doc := r.JSON()
		assert.Equal(t, "application/pdf", doc["content_type"])
		docID := doc["id"].(string)

		r = api.Do("GET", "/api/v1/students/"+studentID+"/documents/"+docID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, string(pdf), r.Body.String())
		assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
		assert.Contains(t, r.Header().Get("Content-Disposition"), "attachment")
		assert.Contains(t, r.Header().Get("Content-Disposition"), "filename")

		// An HTML file renamed to .pdf is detected and refused.
		body, ct = testutil.Multipart(t, map[string]string{"kind": "other"}, "file", "evil.pdf", []byte("<html><script>alert(1)</script></html>"))
		r = api.DoRaw("POST", "/api/v1/students/"+studentID+"/documents", admin, ct, body)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "file")

		body, ct = testutil.Multipart(t, map[string]string{"kind": "other"}, "", "", nil)
		r = api.DoRaw("POST", "/api/v1/students/"+studentID+"/documents", admin, ct, body)
		assert.Equal(t, 422, r.Code)

		r = api.DoRaw("POST", "/api/v1/students/"+studentID+"/documents", admin, "application/json", strings.NewReader("{}"))
		assert.Equal(t, 400, r.Code)

		assert.Equal(t, 404, api.Do("GET", "/api/v1/students/"+studentID+"/documents/"+docID, otherAdmin, nil).Code)
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/students/"+studentID+"/documents/"+docID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/students/"+studentID+"/documents/"+docID, admin, nil).Code)
	})

	t.Run("csv import", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/students/import/template", teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Contains(t, r.Header().Get("Content-Disposition"), "student-import-template.csv")
		assert.Contains(t, r.Body.String(), "full_name,gender,class,section,roll")

		csv := "full_name,gender,class,section,roll,guardian_name,guardian_phone\n" +
			"Imran,male,Class 6,A,20,Imran Sr,01788000001\n" +
			"Bad,robot,Class 6,A,21,Bad Sr,01788000002\n"

		body, ct := testutil.Multipart(t, nil, "file", "students.csv", []byte(csv))
		r = api.DoRaw("POST", "/api/v1/students/import?dry_run=true", admin, ct, body)
		require.Equal(t, 200, r.Code, r.Body.String())
		res := r.JSON()
		assert.Equal(t, true, res["dry_run"])
		assert.Equal(t, 2.0, res["total_rows"])
		assert.Equal(t, 1.0, res["valid_rows"], "Imran's row is fine (as in the openapi example)")
		assert.Len(t, res["errors"], 1)

		body, ct = testutil.Multipart(t, nil, "file", "students.csv", []byte(csv))
		r = api.DoRaw("POST", "/api/v1/students/import", admin, ct, body)
		assert.Equal(t, 422, r.Code)
		assert.Equal(t, "import_failed", r.ErrCode())
		assert.Len(t, r.ErrDetails()["rows"], 1)
		assert.Equal(t, 1.0, r.ErrDetails()["valid_rows"])

		fixed := strings.Replace(csv, "robot", "male", 1)
		body, ct = testutil.Multipart(t, nil, "file", "students.csv", []byte(fixed))
		r = api.DoRaw("POST", "/api/v1/students/import", admin, ct, body)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, 2.0, r.JSON()["created"])

		body, ct = testutil.Multipart(t, nil, "file", "students.csv", []byte(fixed))
		assert.Equal(t, 403, api.DoRaw("POST", "/api/v1/students/import", teacher, ct, body).Code)
	})

	t.Run("other school sees nothing", func(t *testing.T) {
		assert.Equal(t, 404, api.Do("GET", "/api/v1/students/"+studentID, otherAdmin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/guardians/"+guardianID, otherAdmin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/enrollments/"+enrollmentID, otherAdmin, nil).Code)
		assert.Equal(t, 404, api.Do("DELETE", "/api/v1/students/"+studentID, otherAdmin, nil).Code)
		r := api.Do("GET", "/api/v1/students", otherAdmin, nil)
		assert.Equal(t, 0.0, r.JSON()["meta"].(map[string]any)["total"])
	})

	t.Run("delete", func(t *testing.T) {
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/students/"+studentID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/students/"+studentID, admin, nil).Code)
	})
}
