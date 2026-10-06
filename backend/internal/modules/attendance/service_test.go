package attendance_test

import (
	"context"
	"io"
	"log/slog"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// The tests run "on" Tuesday 10 March 2026, 10:00 in Dhaka.
var (
	now   = time.Date(2026, 3, 10, 10, 0, 0, 0, time.FixedZone("BDT", 6*3600))
	today = time.Date(2026, 3, 10, 0, 0, 0, 0, time.UTC)
)

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	st   students.Service
	sf   staff.Service
	att  attendance.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("attendance-test-secret-at-least-32-chars", 15*time.Minute)
	require.NoError(t, err)
	e := &env{pool: pool}
	e.auth = authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: pauth.NewPasswordHasher(bcrypt.MinCost), Tokens: tokens,
		Notifier: authmod.ConsoleNotifier{Log: discard}, Config: authmod.Config{RefreshTTL: time.Hour, ResetTTL: time.Hour}, Logger: discard,
	})
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)
	e.ac = academics.NewService(pool)
	e.sf = staff.NewService(pool, e.ac, e.auth)
	e.st = students.NewService(pool, e.ac, store, students.WithSectionScope(e.sf))
	e.att = attendance.NewService(pool, e.ac, e.st, e.sf, attendance.WithClock(func() time.Time { return now }))
	return e
}

// school: year 2026, Class 6 with A (3 students) and B (1 student), a
// teacher with a login who is class teacher of 6-A, and an admin user.
type school struct {
	id                 uuid.UUID
	ctx                context.Context
	sixA, sixB         uuid.UUID
	a1, a2, a3, b1     uuid.UUID // enrollment ids
	teacher, admin     context.Context
	teacherID, adminID uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "at"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)
	c6, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: "Class 6", NumericLevel: 6})
	require.NoError(t, err)
	a, err := e.ac.CreateSection(ctx, c6.ID, academics.SectionInput{Name: "A"})
	require.NoError(t, err)
	b, err := e.ac.CreateSection(ctx, c6.ID, academics.SectionInput{Name: "B"})
	require.NoError(t, err)

	s := school{id: sid, ctx: ctx, sixA: a.ID, sixB: b.ID}
	admit := func(name string, section uuid.UUID, roll int, phone string) uuid.UUID {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: name + " Sr", Phone: phone}, Relation: "father"}},
			Placement: students.Placement{ClassID: c6.ID, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p.Enrollments[0].ID
	}
	s.a1 = admit("Asif", a.ID, 1, "01711000001")
	s.a2 = admit("Bina", a.ID, 2, "01711000002")
	s.a3 = admit("Chotu", a.ID, 3, "01711000003")
	s.b1 = admit("Dipu", b.ID, 1, "01711000004")

	k, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Karim", StaffType: staff.TypeTeacher, Gender: "male"})
	require.NoError(t, err)
	k, err = e.sf.CreateAccount(ctx, k.ID, staff.AccountInput{Email: "k@" + sid.String() + ".test", Password: "Teacher@123"})
	require.NoError(t, err)
	_, err = e.sf.SetClassTeacher(ctx, a.ID, k.ID, nil)
	require.NoError(t, err)
	s.teacherID = *k.UserID
	s.teacher = principal(ctx, sid, s.teacherID, attendance.PermRead, attendance.PermWrite, "students:read")

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "adm@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.adminID = adm.ID
	s.admin = principal(ctx, sid, adm.ID, attendance.PermRead, attendance.PermWrite, attendance.PermEditPast, staff.PermAllSections, "students:read")
	return s
}

func principal(ctx context.Context, sid, uid uuid.UUID, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(ctx, &pauth.Principal{UserID: uid, SchoolID: &sid, Permissions: p})
}

func rec(id uuid.UUID, status string) attendance.RecordInput {
	return attendance.RecordInput{EnrollmentID: id, Status: status}
}

func TestAttendance(t *testing.T) {
	e := newEnv(t)

	t.Run("empty register lists every active student in roll order", func(t *testing.T) {
		s := e.newSchool(t)
		reg, err := e.att.Register(s.teacher, s.sixA, today)
		require.NoError(t, err)
		require.Len(t, reg.Entries, 3)
		assert.Equal(t, "Asif", reg.Entries[0].FullName)
		assert.Nil(t, reg.Entries[0].Status)
		assert.Equal(t, 3, reg.Unmarked)
		assert.True(t, reg.Editable)
		assert.Equal(t, "Class 6", reg.ClassName)
	})

	t.Run("teacher marks the whole section today and can re-edit", func(t *testing.T) {
		s := e.newSchool(t)
		reg, err := e.att.Mark(s.teacher, s.sixA, today, []attendance.RecordInput{
			rec(s.a1, "present"), rec(s.a2, "absent"), {EnrollmentID: s.a3, Status: "late", Remarks: "bus late"},
		})
		require.NoError(t, err)
		assert.Equal(t, attendance.Counts{Present: 1, Absent: 1, Late: 1}, reg.Counts)
		assert.Zero(t, reg.Unmarked)
		assert.Equal(t, "bus late", reg.Entries[2].Remarks)

		// Same-day correction is allowed and NOT audited.
		reg, err = e.att.Mark(s.teacher, s.sixA, today, []attendance.RecordInput{rec(s.a2, "present")})
		require.NoError(t, err)
		assert.Equal(t, "present", *reg.Entries[1].Status)

		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE entity = 'attendance' AND school_id = $1`, s.id).Scan(&n))
		assert.Zero(t, n)
	})

	t.Run("edit rules", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.att.Mark(s.teacher, s.sixA, today.AddDate(0, 0, 1), []attendance.RecordInput{rec(s.a1, "present")})
		assert.Contains(t, details(err), "date", "no future dates")

		_, err = e.att.Mark(s.teacher, s.sixA, today.AddDate(0, 0, -1), []attendance.RecordInput{rec(s.a1, "present")})
		assert.Equal(t, "past_edit_forbidden", errCode(t, err))

		reg, err := e.att.Register(s.teacher, s.sixA, today.AddDate(0, 0, -1))
		require.NoError(t, err)
		assert.False(t, reg.Editable, "teachers can read but not edit past days")

		_, err = e.att.Mark(s.teacher, s.sixB, today, []attendance.RecordInput{rec(s.b1, "present")})
		assert.Equal(t, "section_not_assigned", errCode(t, err))
		_, err = e.att.Register(s.teacher, s.sixB, today)
		assert.Equal(t, "section_not_assigned", errCode(t, err))

		_, err = e.att.Mark(s.admin, s.sixA, day("2025-12-31"), []attendance.RecordInput{rec(s.a1, "present")})
		assert.Contains(t, details(err), "date", "outside the academic year")
	})

	t.Run("admin edits a past day and it is audited", func(t *testing.T) {
		s := e.newSchool(t)
		yesterday := today.AddDate(0, 0, -1)
		_, err := e.att.Mark(s.ctx, s.sixA, yesterday, []attendance.RecordInput{rec(s.a1, "absent"), rec(s.a2, "present")})
		require.NoError(t, err, "system callers (seed) may write past days")

		reg, err := e.att.Mark(s.admin, s.sixA, yesterday, []attendance.RecordInput{rec(s.a1, "leave"), rec(s.a2, "present"), rec(s.a3, "absent")})
		require.NoError(t, err)
		assert.Equal(t, attendance.Counts{Present: 1, Absent: 1, Leave: 1}, reg.Counts)

		var before, after map[string]any
		var actor uuid.UUID
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT before, after, actor_id FROM audit_logs WHERE action = 'attendance.edit_past' AND school_id = $1`, s.id,
		).Scan(&before, &after, &actor))
		assert.Equal(t, s.adminID, actor)
		assert.Equal(t, "2026-03-09", after["date"])
		// Only real changes are listed: a1 absent->leave, a3 new; a2 unchanged.
		assert.Equal(t, map[string]any{s.a1.String(): "absent"}, before["statuses"])
		assert.Equal(t, map[string]any{s.a1.String(): "leave", s.a3.String(): "absent"}, after["statuses"])
	})

	t.Run("bad records are refused", func(t *testing.T) {
		s := e.newSchool(t)
		cases := map[string][]attendance.RecordInput{
			"other section": {rec(s.b1, "present")},
			"duplicate":     {rec(s.a1, "present"), rec(s.a1, "absent")},
			"bad status":    {rec(s.a1, "sleeping")},
			"unknown":       {rec(uuid.New(), "present")},
		}
		for name, recs := range cases {
			t.Run(name, func(t *testing.T) {
				_, err := e.att.Mark(s.teacher, s.sixA, today, recs)
				assert.Equal(t, httpx.CodeValidation, errCode(t, err))
			})
		}
		_, err := e.att.Mark(s.teacher, s.sixA, today, nil)
		assert.Contains(t, details(err), "records")
	})

	t.Run("daily report", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.att.Mark(s.ctx, s.sixA, today, []attendance.RecordInput{rec(s.a1, "present"), rec(s.a2, "absent")})
		require.NoError(t, err)
		_, err = e.att.Mark(s.ctx, s.sixB, today, []attendance.RecordInput{rec(s.b1, "late")})
		require.NoError(t, err)

		rows, err := e.att.DailyReport(s.admin, today, nil)
		require.NoError(t, err)
		require.Len(t, rows, 2)
		assert.Equal(t, "A", rows[0].SectionName)
		assert.Equal(t, 3, rows[0].Enrolled)
		assert.Equal(t, attendance.Counts{Present: 1, Absent: 1}, rows[0].Counts)
		assert.Equal(t, 1, rows[0].Unmarked)
		assert.Equal(t, attendance.Counts{Late: 1}, rows[1].Counts)

		mine, err := e.att.DailyReport(s.teacher, today, nil)
		require.NoError(t, err)
		require.Len(t, mine, 1, "a teacher only sees their own sections")
		assert.Equal(t, s.sixA, mine[0].SectionID)
	})

	t.Run("monthly report and student history", func(t *testing.T) {
		s := e.newSchool(t)
		days := []struct {
			d          string
			a1, a2, a3 string
		}{
			{"2026-03-01", "present", "present", "absent"},
			{"2026-03-02", "present", "late", "absent"},
			{"2026-03-03", "leave", "present", "present"},
			{"2026-03-04", "present", "absent", "present"},
			{"2026-02-27", "absent", "absent", "absent"}, // other month: ignored
		}
		for _, d := range days {
			_, err := e.att.Mark(s.ctx, s.sixA, day(d.d), []attendance.RecordInput{rec(s.a1, d.a1), rec(s.a2, d.a2), rec(s.a3, d.a3)})
			require.NoError(t, err)
		}

		rep, err := e.att.MonthlyReport(s.teacher, s.sixA, day("2026-03-15"))
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-01"), rep.Month)
		require.Len(t, rep.Rows, 3)
		assert.Equal(t, attendance.Counts{Present: 3, Leave: 1}, rep.Rows[0].Counts)
		assert.Equal(t, attendance.Counts{Present: 2, Late: 1, Absent: 1}, rep.Rows[1].Counts)
		pct, ok := attendance.Percentage(rep.Rows[0].Counts)
		assert.True(t, ok)
		assert.InDelta(t, 100, pct, 1e-9, "leave doesn't count against Asif")
		pct, _ = attendance.Percentage(rep.Rows[2].Counts)
		assert.InDelta(t, 50, pct, 1e-9)

		hist, err := e.att.StudentAttendance(s.teacher, s.a2, day("2026-03-01"), day("2026-03-31"))
		require.NoError(t, err)
		assert.Len(t, hist.Days, 4)
		assert.Equal(t, "late", hist.Days[1].Status)
		assert.Equal(t, attendance.Counts{Present: 2, Late: 1, Absent: 1}, hist.Counts)

		_, err = e.att.StudentAttendance(s.teacher, s.b1, day("2026-03-01"), day("2026-03-31"))
		assert.Equal(t, "enrollment_not_found", errCode(t, err), "6-B student is outside the teacher's sections")
		_, err = e.att.StudentAttendance(s.admin, s.a1, day("2026-03-31"), day("2026-03-01"))
		assert.Contains(t, details(err), "to")
	})

	t.Run("tenant isolation", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		_, err := e.att.Register(b.admin, a.sixA, today)
		assert.Equal(t, "section_not_found", errCode(t, err))
		_, err = e.att.Mark(b.admin, a.sixA, today, []attendance.RecordInput{rec(a.a1, "present")})
		assert.Equal(t, "section_not_found", errCode(t, err))
		_, err = e.att.Mark(b.admin, b.sixA, today, []attendance.RecordInput{rec(a.a1, "present")})
		assert.Contains(t, details(err), "records[0].enrollment_id", "another school's enrollment")
		_, err = e.att.StudentAttendance(b.admin, a.a1, today, today)
		assert.Equal(t, "enrollment_not_found", errCode(t, err))
	})

	t.Run("today follows Asia/Dhaka", func(t *testing.T) {
		// 20:30 UTC on 9 March is already 10 March 02:30 in Dhaka.
		late := attendance.NewService(e.pool, e.ac, e.st, e.sf, attendance.WithClock(func() time.Time {
			return time.Date(2026, 3, 9, 20, 30, 0, 0, time.UTC)
		}))
		assert.Equal(t, today, late.Today())
	})
}
