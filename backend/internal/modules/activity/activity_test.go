package activity_test

import (
	"context"
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// names is a stand-in for the auth module's UserNames.
type names map[uuid.UUID]string

func (n names) UserNames(_ context.Context, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	out := map[uuid.UUID]string{}
	for _, id := range ids {
		if v, ok := n[id]; ok {
			out[id] = v
		}
	}
	return out, nil
}

func TestActivity(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	sid := testutil.CreateSchool(t, pool, "ac"+uuid.NewString()[:8])
	other := testutil.CreateSchool(t, pool, "ao"+uuid.NewString()[:8])
	nasrin := testutil.CreateUser(t, pool, sid, "Nasrin Akter")
	users := names{nasrin: "Nasrin Akter"}
	svc := activity.NewService(pool, users)

	as := func(school, user uuid.UUID) context.Context {
		return pauth.WithPrincipal(testutil.SchoolCtx(school), &pauth.Principal{UserID: user, SchoolID: &school})
	}
	record := func(ctx context.Context, e audit.Entry) {
		t.Helper()
		require.NoError(t, audit.Record(ctx, pool, e))
	}
	payID, examSubject := uuid.New(), uuid.New()
	// Oldest first. The system (no principal) admits a student.
	record(testutil.SchoolCtx(sid), audit.Entry{Action: "student.admit", Entity: "student", After: map[string]any{"full_name": "Asif", "student_code": "20260001"}})
	record(as(sid, nasrin), audit.Entry{Action: "marks.save", Entity: "marks", EntityID: &examSubject,
		Before: map[string]any{"marks": []any{1, 2}}, After: map[string]any{"marks": []any{3, 4}, "exam_id": uuid.NewString()}})
	record(as(sid, nasrin), audit.Entry{Action: "payment.create", Entity: "payment", EntityID: &payID,
		After: map[string]any{"receipt_no": "R-2026-0007", "amount_poisha": 120000, "method": "cash"}})
	record(testutil.SchoolCtx(other), audit.Entry{Action: "student.admit", Entity: "student", After: map[string]any{"full_name": "Other school"}})

	t.Run("newest first with actors and details", func(t *testing.T) {
		items, total, err := svc.List(testutil.SchoolCtx(sid), activity.Filter{}, httpx.Page{Page: 1, PageSize: 10})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total, "not the other school's row")
		require.Len(t, items, 3)

		pay := items[0]
		assert.Equal(t, "payment.create", pay.Action)
		assert.Equal(t, &payID, pay.EntityID)
		assert.Equal(t, "Nasrin Akter", pay.ActorName)
		assert.Equal(t, map[string]any{"receipt_no": "R-2026-0007", "amount_poisha": float64(120000), "method": "cash"}, pay.Details)

		assert.Equal(t, map[string]any{}, items[1].Details, "mark lists and ids stay in the log")

		admit := items[2]
		assert.Nil(t, admit.ActorID, "done by the system")
		assert.Empty(t, admit.ActorName)
		assert.Equal(t, "Asif", admit.Details["full_name"])
	})

	t.Run("filter and pages", func(t *testing.T) {
		items, total, err := svc.List(testutil.SchoolCtx(sid), activity.Filter{Entity: "student"}, httpx.Page{Page: 1, PageSize: 10})
		require.NoError(t, err)
		assert.EqualValues(t, 1, total)
		require.Len(t, items, 1)

		items, total, err = svc.List(testutil.SchoolCtx(sid), activity.Filter{}, httpx.Page{Page: 2, PageSize: 2})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)
		require.Len(t, items, 1)
		assert.Equal(t, "student.admit", items[0].Action)

		_, _, err = svc.List(testutil.SchoolCtx(sid), activity.Filter{Entity: "spaceship"}, httpx.Page{Page: 1, PageSize: 10})
		assert.Contains(t, httpx.AsAppError(err).Details, "entity")

		recent, err := svc.Recent(testutil.SchoolCtx(sid), 2)
		require.NoError(t, err)
		assert.Len(t, recent, 2)
	})

	t.Run("http", func(t *testing.T) {
		api := testutil.NewAPI(t, activity.NewHandler(svc).Routes)
		assert.Equal(t, 403, api.Do("GET", "/api/v1/activity", api.As(sid), nil).Code)
		assert.Equal(t, 401, api.Do("GET", "/api/v1/activity", "", nil).Code)

		admin := api.As(sid, activity.PermRead)
		r := api.Do("GET", "/api/v1/activity?page_size=2", admin, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		data := r.JSON()["data"].([]any)
		require.Len(t, data, 2)
		first := data[0].(map[string]any)
		assert.Equal(t, "payment.create", first["action"])
		assert.Equal(t, "Nasrin Akter", first["actor"].(map[string]any)["full_name"])
		assert.EqualValues(t, 3, r.JSON()["meta"].(map[string]any)["total"])

		r = api.Do("GET", "/api/v1/activity?entity=student", admin, nil)
		require.Equal(t, 200, r.Code)
		item := r.JSON()["data"].([]any)[0].(map[string]any)
		assert.Nil(t, item["actor"], "the system")
		assert.Equal(t, 422, api.Do("GET", "/api/v1/activity?entity=spaceship", admin, nil).Code)
	})
}
