package academics_test

import (
	"fmt"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestAcademicsHTTP(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	h := academics.NewHandler(academics.NewService(pool))
	api := testutil.NewAPI(t, h.Routes)

	school := testutil.CreateSchool(t, pool, "httpa")
	other := testutil.CreateSchool(t, pool, "httpb")
	admin := api.As(school, academics.PermRead, academics.PermWrite)
	teacher := api.As(school, academics.PermRead)
	nobody := api.As(school)
	otherAdmin := api.As(other, academics.PermRead, academics.PermWrite)

	t.Run("auth and permissions", func(t *testing.T) {
		assert.Equal(t, 401, api.Do("GET", "/api/v1/classes", "", nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/classes", nobody, nil).Code)
		assert.Equal(t, 200, api.Do("GET", "/api/v1/classes", teacher, nil).Code)

		r := api.Do("POST", "/api/v1/classes", teacher, map[string]any{"name": "Class 6", "numeric_level": 6})
		assert.Equal(t, 403, r.Code)
		assert.Equal(t, "forbidden", r.ErrCode())
		assert.Equal(t, []any{"academics:write"}, r.ErrDetails()["missing_permissions"])
	})

	t.Run("academic year lifecycle", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/academic-years", admin, map[string]any{
			"name": "2026", "start_date": "2026-01-01", "end_date": "2026-12-31",
		})
		require.Equal(t, 201, r.Code, r.Body.String())
		y := r.JSON()
		assert.Equal(t, "2026-01-01", y["start_date"], "dates are plain YYYY-MM-DD")
		assert.Equal(t, false, y["is_active"])
		id := y["id"].(string)

		assert.Equal(t, "no_active_academic_year", api.Do("GET", "/api/v1/academic-years/active", teacher, nil).ErrCode())

		r = api.Do("POST", "/api/v1/academic-years/"+id+"/activate", admin, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["is_active"])

		r = api.Do("GET", "/api/v1/academic-years/active", teacher, nil)
		assert.Equal(t, id, r.JSON()["id"])

		r = api.Do("PUT", "/api/v1/academic-years/"+id, admin, map[string]any{
			"name": "2026 Session", "start_date": "2026-01-01", "end_date": "2026-12-31",
		})
		assert.Equal(t, 200, r.Code)
		assert.Equal(t, "2026 Session", r.JSON()["name"])

		assert.Equal(t, 409, api.Do("DELETE", "/api/v1/academic-years/"+id, admin, nil).Code)

		r = api.Do("GET", "/api/v1/academic-years?page=1&page_size=10", teacher, nil)
		require.Equal(t, 200, r.Code)
		body := r.JSON()
		assert.Len(t, body["data"], 1)
		assert.Equal(t, map[string]any{"page": 1.0, "page_size": 10.0, "total": 1.0, "total_pages": 1.0}, body["meta"])
	})

	t.Run("academic year validation", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/academic-years", admin, map[string]any{"name": "", "start_date": "2026-01-01"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "name")
		assert.Contains(t, r.ErrDetails(), "end_date")

		r = api.Do("POST", "/api/v1/academic-years", admin, map[string]any{"name": "x", "start_date": "01/01/2026", "end_date": "2026-12-31"})
		assert.Equal(t, 400, r.Code, r.Body.String())

		r = api.Do("POST", "/api/v1/academic-years", admin, map[string]any{"name": "x", "start_date": "2026-12-31", "end_date": "2026-01-01"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "end_date")
	})

	t.Run("classes, sections and subjects end to end", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/classes", admin, map[string]any{"name": "KG", "numeric_level": 0})
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, 0.0, r.JSON()["numeric_level"], "level 0 (KG) is accepted")

		r = api.Do("POST", "/api/v1/classes", admin, map[string]any{"name": "Class 9", "numeric_level": 9})
		require.Equal(t, 201, r.Code)
		classID := r.JSON()["id"].(string)

		r = api.Do("POST", "/api/v1/classes", admin, map[string]any{"name": "No level"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "numeric_level")

		r = api.Do("POST", "/api/v1/classes/"+classID+"/sections", admin, map[string]any{"name": "A", "capacity": 45})
		require.Equal(t, 201, r.Code, r.Body.String())
		sectionID := r.JSON()["id"].(string)
		assert.Equal(t, 45.0, r.JSON()["capacity"])

		r = api.Do("POST", "/api/v1/classes/"+classID+"/sections", admin, map[string]any{"name": "A"})
		assert.Equal(t, 409, r.Code)
		assert.Contains(t, r.ErrDetails(), "name")

		r = api.Do("GET", "/api/v1/classes/"+classID, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["sections"], 1)

		r = api.Do("PUT", "/api/v1/sections/"+sectionID, admin, map[string]any{"name": "Padma", "capacity": nil})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Nil(t, r.JSON()["capacity"])

		r = api.Do("POST", "/api/v1/subjects", admin, map[string]any{
			"code": "126", "name": "Higher Mathematics", "name_bn": "উচ্চতর গণিত",
			"cq_full_marks": 50, "cq_pass_marks": 17, "mcq_full_marks": 25, "mcq_pass_marks": 8,
			"practical_full_marks": 25, "practical_pass_marks": 8,
		})
		require.Equal(t, 201, r.Code, r.Body.String())
		subj := r.JSON()
		assert.Equal(t, 100.0, subj["total_full_marks"])
		assert.Equal(t, "উচ্চতর গণিত", subj["name_bn"])

		r = api.Do("POST", "/api/v1/subjects", admin, map[string]any{"code": "1", "name": "Bad", "cq_full_marks": 50, "cq_pass_marks": 60})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "cq_pass_marks")

		r = api.Do("PUT", "/api/v1/classes/"+classID+"/subjects", admin, map[string]any{
			"subjects": []map[string]any{{"subject_id": subj["id"], "is_optional": true}},
		})
		require.Equal(t, 200, r.Code, r.Body.String())
		list := r.JSON()["data"].([]any)
		require.Len(t, list, 1)
		assert.Equal(t, true, list[0].(map[string]any)["is_optional"])

		r = api.Do("PUT", "/api/v1/classes/"+classID+"/subjects", admin, map[string]any{
			"subjects": []map[string]any{{"subject_id": "not-a-uuid"}},
		})
		assert.Equal(t, 422, r.Code)

		r = api.Do("GET", "/api/v1/subjects?q=higher", teacher, nil)
		assert.Equal(t, 1.0, r.JSON()["meta"].(map[string]any)["total"])

		assert.Equal(t, "subject_in_use", api.Do("DELETE", "/api/v1/subjects/"+subj["id"].(string), admin, nil).ErrCode())
		assert.Equal(t, "class_has_sections", api.Do("DELETE", "/api/v1/classes/"+classID, admin, nil).ErrCode())
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/sections/"+sectionID, admin, nil).Code)
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/classes/"+classID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/classes/"+classID, admin, nil).Code)
	})

	t.Run("other school sees 404 for everything", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/classes", admin, map[string]any{"name": "Class 10", "numeric_level": 10})
		require.Equal(t, 201, r.Code)
		id := r.JSON()["id"].(string)

		for _, req := range []struct{ method, path string }{
			{"GET", "/api/v1/classes/" + id},
			{"PUT", "/api/v1/classes/" + id},
			{"DELETE", "/api/v1/classes/" + id},
			{"GET", "/api/v1/classes/" + id + "/sections"},
			{"POST", "/api/v1/classes/" + id + "/sections"},
			{"GET", "/api/v1/classes/" + id + "/subjects"},
		} {
			t.Run(fmt.Sprintf("%s %s", req.method, req.path), func(t *testing.T) {
				var body any
				switch req.method {
				case "PUT":
					body = map[string]any{"name": "hacked", "numeric_level": 1}
				case "POST":
					body = map[string]any{"name": "Z"}
				}
				assert.Equal(t, 404, api.Do(req.method, req.path, otherAdmin, body).Code)
			})
		}

		r = api.Do("GET", "/api/v1/classes", otherAdmin, nil)
		assert.Equal(t, 0.0, r.JSON()["meta"].(map[string]any)["total"])
	})

	t.Run("malformed ids are 404", func(t *testing.T) {
		assert.Equal(t, 404, api.Do("GET", "/api/v1/classes/not-a-uuid", admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/subjects/123", admin, nil).Code)
	})
}
