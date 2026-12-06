package events_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// Tests run "on" Sunday 15 March 2026, 23:30 in Dhaka (17:30 UTC): late
// enough that the UTC date and the Dhaka date are the same, early enough
// to catch code that uses the server's date instead of Dhaka's.
var now = time.Date(2026, 3, 15, 23, 30, 0, 0, time.FixedZone("BDT", 6*3600))

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func minute(v int) *int { return &v }

type env struct {
	pool *pgxpool.Pool
	svc  events.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	return &env{pool: pool, svc: events.NewService(events.Deps{Pool: pool, Now: func() time.Time { return now }})}
}

func (e *env) as(t *testing.T, sid uuid.UUID, roles []string, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	uid := testutil.CreateUser(t, e.pool, sid, roles[0]) // a real user: changes are audited
	return pauth.WithPrincipal(testutil.SchoolCtx(sid), &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: roles, Permissions: p})
}

func titles(list []events.Event) []string {
	out := make([]string, len(list))
	for i, e := range list {
		out[i] = e.Title
	}
	return out
}

func TestEvents(t *testing.T) {
	e := newEnv(t)
	sid := testutil.CreateSchool(t, e.pool, "ev"+uuid.NewString()[:8])
	admin := e.as(t, sid, []string{"school_admin"}, events.PermRead, events.PermWrite)
	teacher := e.as(t, sid, []string{"teacher"}, events.PermRead)
	guardian := e.as(t, sid, []string{"guardian"}, events.PermRead)

	mk := func(in events.Input) events.Event {
		t.Helper()
		ev, err := e.svc.CreateEvent(admin, in)
		require.NoError(t, err)
		return ev
	}
	langDay := mk(events.Input{Title: "Language Day", Category: "holiday", StartDate: day("2026-02-21")})
	mk(events.Input{Title: "Half-yearly exams", Category: "exam", StartDate: day("2026-03-10"), EndDate: day("2026-03-16")})
	meeting := mk(events.Input{
		Title: "Parents meeting", Category: "meeting", StartDate: day("2026-03-21"),
		StartMinute: minute(10 * 60), EndMinute: minute(12 * 60), Location: "Hall", AudienceRoles: []string{"guardian", "teacher"},
	})
	mk(events.Input{Title: "Staff training", Category: "academic", StartDate: day("2026-03-18"), AudienceRoles: []string{"teacher"}})
	mk(events.Input{Title: "Independence Day", Category: "holiday", StartDate: day("2026-03-26")})

	t.Run("create returns the stored event", func(t *testing.T) {
		assert.Equal(t, "meeting", meeting.Category)
		assert.False(t, meeting.AllDay())
		assert.Equal(t, 600, *meeting.StartMinute)
		assert.Equal(t, day("2026-03-21"), meeting.EndDate, "end date defaults to the start date")
		assert.True(t, langDay.AllDay())
	})

	t.Run("a month of the calendar, per viewer", func(t *testing.T) {
		march := events.ListFilter{From: day("2026-03-01"), To: day("2026-03-31")}
		got, err := e.svc.ListEvents(admin, march)
		require.NoError(t, err)
		assert.Equal(t, []string{"Half-yearly exams", "Staff training", "Parents meeting", "Independence Day"}, titles(got),
			"managers see every event, earliest first")

		got, err = e.svc.ListEvents(guardian, march)
		require.NoError(t, err)
		assert.Equal(t, []string{"Half-yearly exams", "Parents meeting", "Independence Day"}, titles(got), "not the teachers' training")

		got, err = e.svc.ListEvents(teacher, events.ListFilter{From: day("2026-03-01"), To: day("2026-03-31"), Category: "holiday"})
		require.NoError(t, err)
		assert.Equal(t, []string{"Independence Day"}, titles(got))
	})

	t.Run("a range catches events that overlap it", func(t *testing.T) {
		got, err := e.svc.ListEvents(teacher, events.ListFilter{From: day("2026-03-15"), To: day("2026-03-15")})
		require.NoError(t, err)
		assert.Equal(t, []string{"Half-yearly exams"}, titles(got), "started on the 10th, still running")
	})

	t.Run("list validation", func(t *testing.T) {
		for name, f := range map[string]events.ListFilter{
			"from": {To: day("2026-03-31")},
			"to":   {From: day("2026-03-31"), To: day("2026-03-01")},
		} {
			_, err := e.svc.ListEvents(admin, f)
			assert.Contains(t, httpx.AsAppError(err).Details, name)
		}
		_, err := e.svc.ListEvents(admin, events.ListFilter{From: day("2026-01-01"), To: day("2027-06-01")})
		assert.Contains(t, httpx.AsAppError(err).Details, "to", "at most a year")
		_, err = e.svc.ListEvents(admin, events.ListFilter{From: day("2026-01-01"), To: day("2026-01-31"), Category: "party"})
		assert.Contains(t, httpx.AsAppError(err).Details, "category")
	})

	t.Run("upcoming starts today (Dhaka) and includes running events", func(t *testing.T) {
		got, err := e.svc.Upcoming(teacher, 3)
		require.NoError(t, err)
		assert.Equal(t, []string{"Half-yearly exams", "Staff training", "Parents meeting"}, titles(got))

		got, err = e.svc.Upcoming(guardian, 0) // 0 = the default (5)
		require.NoError(t, err)
		assert.Equal(t, []string{"Half-yearly exams", "Parents meeting", "Independence Day"}, titles(got))
	})

	t.Run("get hides events meant for others", func(t *testing.T) {
		_, err := e.svc.GetEvent(guardian, meeting.ID)
		require.NoError(t, err)
		training, err := e.svc.ListEvents(admin, events.ListFilter{From: day("2026-03-18"), To: day("2026-03-18")})
		require.NoError(t, err)
		require.Len(t, training, 1)
		_, err = e.svc.GetEvent(guardian, training[0].ID)
		assert.ErrorIs(t, err, events.ErrEventNotFound)
	})

	t.Run("update and delete", func(t *testing.T) {
		up, err := e.svc.UpdateEvent(admin, meeting.ID, events.Input{
			Title: "Parents meeting (moved)", Category: "meeting", StartDate: day("2026-03-22"), AudienceRoles: []string{"guardian"},
		})
		require.NoError(t, err)
		assert.True(t, up.AllDay(), "times removed")
		assert.Equal(t, day("2026-03-22"), up.StartDate)
		_, err = e.svc.GetEvent(teacher, meeting.ID)
		assert.ErrorIs(t, err, events.ErrEventNotFound, "no longer for teachers")

		_, err = e.svc.UpdateEvent(admin, meeting.ID, events.Input{Title: ""})
		assert.Contains(t, httpx.AsAppError(err).Details, "title")

		require.NoError(t, e.svc.DeleteEvent(admin, meeting.ID))
		assert.ErrorIs(t, e.svc.DeleteEvent(admin, meeting.ID), events.ErrEventNotFound)
		_, err = e.svc.UpdateEvent(admin, meeting.ID, events.Input{Title: "x", StartDate: day("2026-03-22")})
		assert.ErrorIs(t, err, events.ErrEventNotFound)
	})

	t.Run("every change is audited", func(t *testing.T) {
		rows, err := e.pool.Query(context.Background(),
			`SELECT action FROM audit_logs WHERE school_id = $1 AND entity_id = $2 ORDER BY created_at, id`, sid, meeting.ID)
		require.NoError(t, err)
		var actions []string
		for rows.Next() {
			var a string
			require.NoError(t, rows.Scan(&a))
			actions = append(actions, a)
		}
		require.NoError(t, rows.Err())
		assert.Equal(t, []string{"event.create", "event.update", "event.delete"}, actions)
	})

	t.Run("schools are separate", func(t *testing.T) {
		other := testutil.CreateSchool(t, e.pool, "eo"+uuid.NewString()[:8])
		got, err := e.svc.ListEvents(e.as(t, other, []string{"school_admin"}, events.PermRead, events.PermWrite),
			events.ListFilter{From: day("2026-01-01"), To: day("2026-12-31")})
		require.NoError(t, err)
		assert.Empty(t, got)
		_, err = e.svc.GetEvent(e.as(t, other, []string{"school_admin"}, events.PermWrite), langDay.ID)
		assert.ErrorIs(t, err, events.ErrEventNotFound)
	})
}
