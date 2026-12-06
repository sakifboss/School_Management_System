package events_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestEventsHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, events.NewHandler(e.svc).Routes)
	sid := testutil.CreateSchool(t, e.pool, "eh"+uuid.NewString()[:8])
	admin := api.AsRoles(sid, testutil.CreateUser(t, e.pool, sid, "Admin"), []string{"school_admin"}, events.PermRead, events.PermWrite)
	teacher := api.AsRoles(sid, testutil.CreateUser(t, e.pool, sid, "Teacher"), []string{"teacher"}, events.PermRead)
	nobody := api.As(sid)

	var id string

	t.Run("create and validate", func(t *testing.T) {
		body := map[string]any{
			"title": "Parents meeting", "category": "meeting", "start_date": "2026-03-21",
			"start_time": "10:00", "end_time": "12:00", "location": "Hall", "audience_roles": []string{"teacher", "guardian"},
		}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/events", teacher, body).Code)

		r := api.Do("POST", "/api/v1/events", admin, map[string]any{"title": "x", "start_date": "2026-03-21", "start_time": "10am", "end_time": "12:00"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "start_time")

		r = api.Do("POST", "/api/v1/events", admin, map[string]any{"title": "", "start_date": "2026-03-21", "category": "party"})
		assert.Equal(t, 422, r.Code)

		r = api.Do("POST", "/api/v1/events", admin, map[string]any{"title": "x", "start_date": "21/03/2026"})
		assert.Equal(t, 400, r.Code, "dates are YYYY-MM-DD (a body that doesn't decode is a bad request)")

		r = api.Do("POST", "/api/v1/events", admin, body)
		require.Equal(t, 201, r.Code, r.Body.String())
		ev := r.JSON()
		id = ev["id"].(string)
		assert.Equal(t, "2026-03-21", ev["start_date"])
		assert.Equal(t, "2026-03-21", ev["end_date"])
		assert.Equal(t, false, ev["all_day"])
		assert.Equal(t, "10:00", ev["start_time"])
		assert.Equal(t, "12:00", ev["end_time"])
		assert.Equal(t, []any{"guardian", "teacher"}, ev["audience_roles"])

		r = api.Do("POST", "/api/v1/events", admin, map[string]any{"title": "Independence Day", "category": "holiday", "start_date": "2026-03-26"})
		require.Equal(t, 201, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["all_day"])
		assert.Nil(t, r.JSON()["start_time"])
	})

	t.Run("list a month", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", "/api/v1/events?from=2026-03-01&to=2026-03-31", nobody, nil).Code)

		r := api.Do("GET", "/api/v1/events?from=2026-03-01&to=2026-03-31", teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		data := r.JSON()["data"].([]any)
		require.Len(t, data, 2)
		assert.Equal(t, "Parents meeting", data[0].(map[string]any)["title"])

		r = api.Do("GET", "/api/v1/events?from=2026-03-01&to=2026-03-31&category=holiday", teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 1)

		r = api.Do("GET", "/api/v1/events?from=March&to=2026-03-31", teacher, nil)
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "from")
		assert.Equal(t, 422, api.Do("GET", "/api/v1/events", teacher, nil).Code, "from and to are required")
	})

	t.Run("upcoming", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/events/upcoming?limit=1", teacher, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		data := r.JSON()["data"].([]any)
		require.Len(t, data, 1)
		assert.Equal(t, "Parents meeting", data[0].(map[string]any)["title"])
		assert.Equal(t, 422, api.Do("GET", "/api/v1/events/upcoming?limit=100", teacher, nil).Code)
	})

	t.Run("get, update, delete", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/events/"+id, teacher, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, "Hall", r.JSON()["location"])

		upd := map[string]any{"title": "Parents meeting", "category": "meeting", "start_date": "2026-03-21", "audience_roles": []string{"guardian"}}
		assert.Equal(t, 403, api.Do("PUT", "/api/v1/events/"+id, teacher, upd).Code)
		r = api.Do("PUT", "/api/v1/events/"+id, admin, upd)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, true, r.JSON()["all_day"])

		r = api.Do("GET", "/api/v1/events/"+id, teacher, nil)
		assert.Equal(t, 404, r.Code, "now for guardians only")
		assert.Equal(t, "event_not_found", r.ErrCode())

		assert.Equal(t, 403, api.Do("DELETE", "/api/v1/events/"+id, teacher, nil).Code)
		assert.Equal(t, 204, api.Do("DELETE", "/api/v1/events/"+id, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/events/"+id, admin, nil).Code)
		assert.Equal(t, 404, api.Do("GET", "/api/v1/events/not-a-uuid", admin, nil).Code)
	})
}
