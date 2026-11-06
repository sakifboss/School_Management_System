package timetable_test

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestTimetableHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, timetable.NewHandler(e.tt).Routes)
	s := e.newSchool(t)
	sid := testutil.SchoolIDFrom(s.ctx)
	admin := api.As(sid, timetable.PermRead, timetable.PermWrite)
	teacher := api.As(sid, timetable.PermRead)
	nobody := api.As(sid)

	t.Run("periods and rooms", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", "/api/v1/periods", nobody, nil).Code)
		r := api.Do("GET", "/api/v1/periods", teacher, nil)
		require.Equal(t, 200, r.Code)
		first := r.JSON()["data"].([]any)[0].(map[string]any)
		assert.Equal(t, "08:00", first["start_time"])
		assert.Equal(t, "08:45", first["end_time"])

		assert.Equal(t, 403, api.Do("POST", "/api/v1/periods", teacher, map[string]any{"name": "4th", "start_time": "11:00", "end_time": "11:45"}).Code)
		r = api.Do("POST", "/api/v1/periods", admin, map[string]any{"name": "4th period", "start_time": "11:00", "end_time": "7pm"})
		require.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "end_time")
		r = api.Do("POST", "/api/v1/periods", admin, map[string]any{"name": "4th period", "start_time": "11:00", "end_time": "11:45"})
		require.Equal(t, 201, r.Code, r.Body.String())
		id := r.JSON()["id"].(string)
		r = api.Do("PUT", "/api/v1/periods/"+id, admin, map[string]any{"name": "4th period", "start_time": "11:05", "end_time": "11:50"})
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "11:05", r.JSON()["start_time"])
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/periods/"+id, admin, nil).Code)

		r = api.Do("POST", "/api/v1/rooms", admin, map[string]any{"name": "Room 102", "capacity": 40})
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, 40.0, r.JSON()["capacity"])
		r = api.Do("POST", "/api/v1/rooms", admin, map[string]any{"name": "room 102"})
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "duplicate", r.ErrCode())
	})

	var entryID string
	t.Run("entries: create, clash (409 with details), move, delete", func(t *testing.T) {
		body := map[string]any{
			"day": "sun", "period_id": s.p1.ID, "section_id": s.c6A, "subject_id": s.math, "staff_id": s.karim, "room_id": s.r101.ID,
		}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/timetable/entries", teacher, body).Code)
		r := api.Do("POST", "/api/v1/timetable/entries", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		got := r.JSON()
		entryID = got["id"].(string)
		assert.Equal(t, "1st period", got["period_name"])
		assert.Equal(t, "08:00", got["start_time"])
		assert.Equal(t, "Class 6", got["class_name"])
		assert.Equal(t, "Karim Hossain", got["staff_name"])
		assert.Equal(t, "Room 101", got["room_name"])

		clash := map[string]any{"day": "sun", "period_id": s.p1.ID, "section_id": s.c6B, "subject_id": s.math, "staff_id": s.karim}
		r = api.Do("POST", "/api/v1/timetable/entries", admin, clash)
		require.Equal(t, 409, r.Code)
		assert.Equal(t, "timetable_clash", r.ErrCode())
		conflicts := r.ErrDetails()["conflicts"].([]any)
		require.Len(t, conflicts, 1)
		c := conflicts[0].(map[string]any)
		assert.Equal(t, "teacher", c["kind"])
		assert.Equal(t, "Karim Hossain already teaches Class 6 · A (Mathematics) on Sunday, 1st period", c["message"])
		assert.Equal(t, entryID, c["entry"].(map[string]any)["id"], "the UI can mark the busy cell")

		r = api.Do("POST", "/api/v1/timetable/entries", admin, map[string]any{"day": "sun", "period_id": "x", "section_id": s.c6A, "subject_id": s.math, "staff_id": s.karim})
		assert.Equal(t, 422, r.Code)

		moved := map[string]any{"day": "mon", "period_id": s.p2.ID, "section_id": s.c6A, "subject_id": s.math, "staff_id": s.karim}
		r = api.Do("PUT", "/api/v1/timetable/entries/"+entryID, admin, moved)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "mon", r.JSON()["day"])
		assert.Nil(t, r.JSON()["room_id"])
	})

	t.Run("views and PDF", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/timetable?section_id="+s.c6A.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		v := r.JSON()
		assert.Equal(t, "section", v["kind"])
		assert.Equal(t, "Class 6 · A", v["name"])
		assert.Len(t, v["entries"], 1)
		assert.Len(t, v["periods"], 4)
		assert.Equal(t, []any{"sat", "sun", "mon", "tue", "wed", "thu"}, v["days"])

		r = api.Do("GET", "/api/v1/timetable?staff_id="+s.karim.String(), teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "teacher", r.JSON()["kind"])

		assert.Equal(t, 422, api.Do("GET", "/api/v1/timetable", teacher, nil).Code, "one of section_id / staff_id / room_id")
		assert.Equal(t, 422, api.Do("GET", "/api/v1/timetable?room_id=nope", teacher, nil).Code)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/timetable?section_id="+s.c6A.String(), nobody, nil).Code)

		r = api.Do("GET", "/api/v1/timetable/pdf?section_id="+s.c6A.String(), teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
		assert.Equal(t, "attachment; filename=routine-class-6-a.pdf", r.Header().Get("Content-Disposition"))

		noPDF := timetable.NewService(timetable.Deps{Pool: e.pool, Academics: e.ac, Staff: e.sf})
		api2 := testutil.NewAPI(t, timetable.NewHandler(noPDF).Routes)
		r = api2.Do("GET", "/api/v1/timetable/pdf?section_id="+s.c6A.String(), api2.As(sid, timetable.PermRead), nil)
		assert.Equal(t, 503, r.Code)
		assert.Equal(t, "pdf_unavailable", r.ErrCode())
	})

	t.Run("delete", func(t *testing.T) {
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/timetable/entries/"+entryID, admin, nil).Code)
		assert.Equal(t, 404, api.Do("DELETE", "/api/v1/timetable/entries/"+entryID, admin, nil).Code)
	})
}
