package exams_test

import (
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestExamsHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, exams.NewHandler(e.ex).Routes)
	s := e.newSchool(t)
	admin := api.AsUser(s.id, s.adminID, exams.PermRead, exams.PermWrite, exams.PermMarks, exams.PermPublish, staff.PermAllSections, "students:read")
	teacher := api.AsUser(s.id, s.teacherID, exams.PermRead, exams.PermMarks, "students:read")

	var examID, mathES string

	t.Run("create and read an exam", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("POST", "/api/v1/exams", teacher, map[string]any{"class_id": s.class, "name": "X"}).Code)
		r := api.Do("POST", "/api/v1/exams", admin, map[string]any{"class_id": s.class, "name": "Half Yearly", "start_date": "2026-06-01"})
		require.Equal(t, 201, r.Code, r.Body.String())
		body := r.JSON()
		examID = body["id"].(string)
		assert.Equal(t, "draft", body["status"])
		subs := body["subjects"].([]any)
		require.Len(t, subs, 4)
		for _, x := range subs {
			if x.(map[string]any)["code"] == "109" {
				mathES = x.(map[string]any)["id"].(string)
			}
		}
		assert.Equal(t, true, subs[3].(map[string]any)["is_optional"])

		r = api.Do("GET", "/api/v1/exams?class_id="+s.class.String(), teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 1)
	})

	t.Run("marks grid and save", func(t *testing.T) {
		url := "/api/v1/exams/" + examID + "/marks"
		r := api.Do("GET", url+"?exam_subject_id="+mathES+"&section_id="+s.nineA.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["editable"])
		assert.Len(t, r.JSON()["rows"], 3)

		r = api.Do("GET", url, teacher, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "exam_subject_id")

		r = api.Do("PUT", url, teacher, map[string]any{
			"exam_subject_id": mathES, "section_id": s.nineA,
			"rows": []map[string]any{{"enrollment_id": s.a1, "cq": 62, "mcq": 28}, {"enrollment_id": s.a2, "cq": 71, "mcq": 1}},
		})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "rows[1].cq")

		r = api.Do("PUT", url, teacher, map[string]any{
			"exam_subject_id": mathES, "section_id": s.nineA,
			"rows": []map[string]any{{"enrollment_id": s.a1, "cq": 62, "mcq": 28}},
		})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, 62.0, r.JSON()["rows"].([]any)[0].(map[string]any)["cq"])
	})

	t.Run("publish, results, marksheet", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/exams/"+examID+"/publish", teacher, nil)
		assert.Equal(t, 403, r.Code, "teachers can't publish")

		r = api.Do("POST", "/api/v1/exams/"+examID+"/publish", admin, nil)
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "marks_missing", r.ErrCode())

		ex, err := e.ex.GetExam(s.admin, mustUUID(t, examID))
		require.NoError(t, err)
		e.enterAll(t, s, ex)

		r = api.Do("POST", "/api/v1/exams/"+examID+"/publish", admin, map[string]any{"allow_missing": false})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, 3.0, r.JSON()["passed"])

		r = api.Do("GET", "/api/v1/exams/"+examID+"/results?section_id="+s.nineA.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		rows := r.JSON()["data"].([]any)
		require.Len(t, rows, 3)
		first := rows[0].(map[string]any)
		assert.Equal(t, "5.00", first["gpa"])
		assert.Equal(t, "A+", first["letter_grade"])
		assert.Equal(t, 1.0, first["merit_position"])

		r = api.Do("GET", "/api/v1/exams/"+examID+"/results/"+s.a3.String(), admin, nil)
		require.Equal(t, 200, r.Code)
		ms := r.JSON()
		assert.Equal(t, "0.00", ms["gpa"])
		assert.Equal(t, []any{"mcq"}, ms["subjects"].([]any)[0].(map[string]any)["failed_parts"])

		r = api.Do("GET", "/api/v1/student-results/"+s.a1.String(), admin, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 1)

		r = api.Do("GET", "/api/v1/exams/"+examID+"/results/"+s.a1.String()+"/marksheet.pdf", admin, nil)
		if os.Getenv("CHROME_URL") == "" {
			assert.Equal(t, 503, r.Code)
		} else {
			require.Equal(t, 200, r.Code, r.Body.String())
			assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
			assert.Contains(t, r.Header().Get("Content-Disposition"), "marksheet-half-yearly-")
			assert.True(t, strings.HasPrefix(r.Body.String(), "%PDF-"))
		}

		r = api.Do("PUT", "/api/v1/exams/"+examID+"/marks", admin, map[string]any{
			"exam_subject_id": mathES, "section_id": s.nineA, "rows": []map[string]any{{"enrollment_id": s.a1, "cq": 1, "mcq": 1}},
		})
		assert.Equal(t, "exam_locked", r.ErrCode())
	})

	t.Run("unlock", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/exams/"+examID+"/unlock", admin, map[string]any{"reason": ""})
		assert.Equal(t, 422, r.Code)
		r = api.Do("POST", "/api/v1/exams/"+examID+"/unlock", admin, map[string]any{"reason": "re-check English scripts"})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "draft", r.JSON()["status"])
	})
}

func mustUUID(t *testing.T, s string) uuid.UUID {
	t.Helper()
	id, err := uuid.Parse(s)
	require.NoError(t, err)
	return id
}
