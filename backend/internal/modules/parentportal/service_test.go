package parentportal_test

import (
	"bytes"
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
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/parentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// Tests run "on" Sunday 15 March 2026, 11:00 in Dhaka.
var now = time.Date(2026, 3, 15, 11, 0, 0, 0, time.FixedZone("BDT", 6*3600))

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

func ptr[T any](v T) *T { return &v }

type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	sf   staff.Service
	st   students.Service
	att  attendance.Service
	tt   timetable.Service
	ns   notices.Service
	ev   events.Service
	ex   exams.Service
	fs   fees.Service
	sp   studentportal.Service
	pp   parentportal.Service
}

// newEnv wires the real services as app.go does, including the scope that
// gives a guardian their children's sections.
func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("parents-panel-test-secret-at-least-32", 15*time.Minute)
	require.NoError(t, err)
	clock := func() time.Time { return now }
	e := &env{pool: pool}
	e.auth = authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: pauth.NewPasswordHasher(bcrypt.MinCost), Tokens: tokens,
		Notifier: authmod.ConsoleNotifier{Log: discard}, Config: authmod.Config{RefreshTTL: time.Hour, ResetTTL: time.Hour}, Logger: discard,
	})
	e.ac = academics.NewService(pool)
	e.sf = staff.NewService(pool, e.ac, e.auth)
	scope := studentportal.Scope{Staff: e.sf, Students: func() studentportal.ScopeStudents { return e.st }}
	e.st = students.NewService(pool, e.ac, storage.NewDB(pool), students.WithSectionScope(scope), students.WithAccounts(e.auth))
	e.att = attendance.NewService(pool, e.ac, e.st, e.sf, attendance.WithClock(clock))
	e.tt = timetable.NewService(timetable.Deps{Pool: pool, Academics: e.ac, Staff: e.sf})
	e.ns = notices.NewService(notices.Deps{Pool: pool, Academics: e.ac, Scope: scope, Store: storage.NewDB(pool), Now: clock})
	e.ev = events.NewService(events.Deps{Pool: pool, Now: clock})
	e.sp = studentportal.NewService(studentportal.Deps{
		Students: e.st, Academics: e.ac, Attendance: e.att, Timetable: e.tt, Notices: e.ns, Events: e.ev, Now: clock,
	})
	// No PDF renderer in tests: PDFs answer 503 pdf_unavailable, which still
	// shows a request got past the Parents panel's checks.
	e.ex = exams.NewService(exams.Deps{Pool: pool, Academics: e.ac, Students: e.st, Scope: e.sf})
	e.fs = fees.NewService(fees.Deps{Pool: pool, Academics: e.ac, Students: e.st, Now: clock})
	e.pp = parentportal.NewService(parentportal.Deps{Students: e.st, Pages: e.sp, Exams: e.ex, Fees: e.fs, Notices: e.ns, Now: clock})
	return e
}

func principal(ctx context.Context, sid, uid uuid.UUID, roles []string, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(ctx, &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: roles, Permissions: p})
}

// What the seeded guardian and student roles have.
var (
	guardianPerms = []string{parentportal.PermGuardian, events.PermRead, "school:read"}
	studentPerms  = []string{studentportal.PermStudent, events.PermRead, "school:read"}
)

// school: 2026 (active); Class 6 A (Asif roll 1, Bina roll 2) and B (Chotu).
// Asif and Chotu are siblings: guardian Jamal. Bina's guardian is Rina.
// Jamal and Rina have logins, and so does Asif (a student).
type school struct {
	id                uuid.UUID
	ctx               context.Context
	c6, sixA, sixB    uuid.UUID
	asif, bina, chotu students.Profile
	jamal, rina       uuid.UUID // guardian ids
	jamalCtx, rinaCtx context.Context
	asifCtx           context.Context
	admin, teacher    context.Context
	karim             staff.Staff
	bangla            uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "pp"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)
	c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: "Class 6", NumericLevel: 6})
	require.NoError(t, err)
	a, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: "A"})
	require.NoError(t, err)
	b, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: "B"})
	require.NoError(t, err)
	bangla, err := e.ac.CreateSubject(ctx, academics.SubjectInput{Code: "101", Name: "Bangla", CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}})
	require.NoError(t, err)
	_, err = e.ac.SetClassSubjects(ctx, c.ID, []academics.ClassSubjectInput{{SubjectID: bangla.ID}})
	require.NoError(t, err)
	s := school{id: sid, ctx: ctx, c6: c.ID, sixA: a.ID, sixB: b.ID, bangla: bangla.ID}

	admit := func(name string, section uuid.UUID, roll int, link students.GuardianLink) students.Profile {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male", DateOfBirth: ptr(day("2014-05-01"))},
			Guardians: []students.GuardianLink{link},
			Placement: students.Placement{ClassID: c.ID, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p
	}
	s.asif = admit("Asif", a.ID, 1, students.GuardianLink{New: &students.GuardianInput{FullName: "Jamal", Phone: "01711000001"}, Relation: "father"})
	s.jamal = s.asif.Guardians[0].ID
	s.bina = admit("Bina", a.ID, 2, students.GuardianLink{New: &students.GuardianInput{FullName: "Rina", Phone: "01711000002"}, Relation: "mother"})
	s.rina = s.bina.Guardians[0].ID
	s.chotu = admit("Chotu", b.ID, 1, students.GuardianLink{GuardianID: &s.jamal, Relation: "father"})

	login := func(gid uuid.UUID, email string) context.Context {
		g, err := e.st.CreateGuardianAccount(ctx, gid, students.AccountInput{Email: email + "@" + sid.String() + ".test", Password: "Parent@123"})
		require.NoError(t, err)
		require.NotNil(t, g.UserID)
		return principal(ctx, sid, *g.UserID, []string{students.RoleGuardian}, guardianPerms...)
	}
	s.jamalCtx = login(s.jamal, "jamal")
	s.rinaCtx = login(s.rina, "rina")
	st, err := e.st.CreateAccount(ctx, s.asif.ID, students.AccountInput{Email: "asif@" + sid.String() + ".test", Password: "Student@123"})
	require.NoError(t, err)
	s.asifCtx = principal(ctx, sid, *st.UserID, []string{students.RoleStudent}, studentPerms...)

	k, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Karim", StaffType: staff.TypeTeacher, Gender: "male"})
	require.NoError(t, err)
	k, err = e.sf.CreateAccount(ctx, k.ID, staff.AccountInput{Email: "k@" + sid.String() + ".test", Password: "Teacher@123"})
	require.NoError(t, err)
	_, err = e.sf.CreateAssignment(ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: b.ID, SubjectID: bangla.ID})
	require.NoError(t, err)
	s.karim = k
	s.teacher = principal(ctx, sid, *k.UserID, []string{"teacher"}, attendance.PermRead, students.PermRead, notices.PermRead)

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.admin = principal(ctx, sid, adm.ID, []string{"school_admin"}, staff.PermAllSections, students.PermRead, students.PermWrite,
		attendance.PermRead, attendance.PermWrite, attendance.PermEditPast,
		notices.PermRead, notices.PermWrite, events.PermRead, events.PermWrite,
		exams.PermRead, exams.PermWrite, exams.PermMarks, exams.PermPublish, fees.PermRead, fees.PermWrite, fees.PermPayments)
	return s
}

func TestGuardianLogins(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	t.Run("a login links the guardian once, with the guardian role and an audit row", func(t *testing.T) {
		g, err := e.st.CurrentGuardian(s.jamalCtx)
		require.NoError(t, err)
		assert.Equal(t, s.jamal, g.ID)

		_, err = e.st.CreateGuardianAccount(s.ctx, s.jamal, students.AccountInput{Email: "again@x.test", Password: "Parent@123"})
		assert.Equal(t, "account_exists", errCode(t, err))

		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_logs WHERE action = 'guardian.account_create' AND entity_id = $1`, s.jamal).Scan(&n))
		assert.Equal(t, 1, n)

		p, err := e.auth.LoadPrincipal(s.ctx, *g.UserID, &s.id)
		require.NoError(t, err)
		assert.Equal(t, []string{"guardian"}, p.Roles)
		assert.True(t, p.Has(parentportal.PermGuardian))
		assert.False(t, p.Has(studentportal.PermStudent))
		assert.False(t, p.Has(students.PermRead), "no office access")
	})

	t.Run("free email, an existing guardian; other logins are not guardians", func(t *testing.T) {
		g, err := e.st.Admit(s.ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: "Dolon", Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: "Dolon Sr", Phone: "01711000009"}, Relation: "father"}},
			Placement: students.Placement{ClassID: s.c6, SectionID: s.sixB, Roll: 2},
		})
		require.NoError(t, err)
		_, err = e.st.CreateGuardianAccount(s.ctx, g.Guardians[0].ID, students.AccountInput{Email: "jamal@" + s.id.String() + ".test", Password: "Parent@123"})
		assert.Equal(t, "email_taken", errCode(t, err))
		_, err = e.st.CreateGuardianAccount(s.ctx, uuid.New(), students.AccountInput{Email: "x@x.test", Password: "Parent@123"})
		assert.Equal(t, "guardian_not_found", errCode(t, err))

		_, err = e.st.CurrentGuardian(s.asifCtx)
		assert.Equal(t, "not_guardian", errCode(t, err))
		_, err = e.pp.Me(s.teacher)
		assert.Equal(t, "not_guardian", errCode(t, err))
	})
}

func TestParentPanel(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	t.Run("me: the guardian and only their linked children", func(t *testing.T) {
		m, err := e.pp.Me(s.jamalCtx)
		require.NoError(t, err)
		assert.Equal(t, "Jamal", m.Guardian.FullName)
		require.Len(t, m.Children, 2)
		assert.Equal(t, "Asif", m.Children[0].FullName)
		assert.Equal(t, "Chotu", m.Children[1].FullName)
		require.NotNil(t, m.Children[1].Enrollment)
		assert.Equal(t, "B", m.Children[1].Enrollment.SectionName)
		assert.Equal(t, "father", m.Children[1].Relation)

		r, err := e.pp.Me(s.rinaCtx)
		require.NoError(t, err)
		require.Len(t, r.Children, 1)
		assert.Equal(t, "Bina", r.Children[0].FullName)
	})

	t.Run("a child's id only works for their own guardian", func(t *testing.T) {
		p, err := e.pp.Child(s.jamalCtx, s.chotu.ID)
		require.NoError(t, err)
		assert.Equal(t, "Chotu", p.FullName)
		require.NotNil(t, p.Enrollment)
		assert.Equal(t, 1, p.Enrollment.Roll)

		for _, id := range []uuid.UUID{s.bina.ID, uuid.New()} {
			_, err := e.pp.Child(s.jamalCtx, id)
			assert.Equal(t, "student_not_found", errCode(t, err), "someone else's child looks like no child")
			_, err = e.pp.ChildAttendance(s.jamalCtx, id, time.Time{})
			assert.Equal(t, "student_not_found", errCode(t, err))
			_, err = e.pp.ChildRoutine(s.jamalCtx, id)
			assert.Equal(t, "student_not_found", errCode(t, err))
			_, err = e.pp.Dashboard(s.jamalCtx, &id)
			assert.Equal(t, "student_not_found", errCode(t, err))
		}
		_, err = e.pp.Child(s.rinaCtx, s.asif.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))
	})

	t.Run("the guardian's section scope is their children's sections", func(t *testing.T) {
		scope := studentportal.Scope{Staff: e.sf, Students: func() studentportal.ScopeStudents { return e.st }}
		all, ids, err := scope.AllowedSections(s.jamalCtx)
		require.NoError(t, err)
		assert.False(t, all)
		assert.ElementsMatch(t, []uuid.UUID{s.sixA, s.sixB}, ids)
		_, ids, err = scope.AllowedSections(s.rinaCtx)
		require.NoError(t, err)
		assert.Equal(t, []uuid.UUID{s.sixA}, ids)
	})

	// Register: 6-A on 2 and 15 March (Asif absent, then late); 6-B on 15 March.
	_, err := e.att.Mark(s.admin, s.sixA, day("2026-03-02"), []attendance.RecordInput{
		{EnrollmentID: s.asif.Enrollments[0].ID, Status: "absent"}, {EnrollmentID: s.bina.Enrollments[0].ID, Status: "present"},
	})
	require.NoError(t, err)
	_, err = e.att.Mark(s.admin, s.sixA, day("2026-03-15"), []attendance.RecordInput{
		{EnrollmentID: s.asif.Enrollments[0].ID, Status: "late"}, {EnrollmentID: s.bina.Enrollments[0].ID, Status: "present"},
	})
	require.NoError(t, err)
	_, err = e.att.Mark(s.admin, s.sixB, day("2026-03-15"), []attendance.RecordInput{{EnrollmentID: s.chotu.Enrollments[0].ID, Status: "present"}})
	require.NoError(t, err)

	t.Run("attendance and routine of each child", func(t *testing.T) {
		a, err := e.pp.ChildAttendance(s.jamalCtx, s.asif.ID, time.Time{})
		require.NoError(t, err)
		assert.Equal(t, attendance.Counts{Absent: 1, Late: 1}, a.Counts)
		c, err := e.pp.ChildAttendance(s.jamalCtx, s.chotu.ID, day("2026-03-01"))
		require.NoError(t, err)
		assert.Equal(t, attendance.Counts{Present: 1}, c.Counts)

		p, err := e.tt.CreatePeriod(s.admin, timetable.PeriodInput{Name: "3rd period", StartMinute: 11*60 + 30, EndMinute: 12*60 + 15})
		require.NoError(t, err)
		_, err = e.tt.CreateEntry(s.admin, timetable.EntryInput{Day: "sun", PeriodID: p.ID, SectionID: s.sixB, SubjectID: s.bangla, StaffID: s.karim.ID})
		require.NoError(t, err)
		r, err := e.pp.ChildRoutine(s.jamalCtx, s.chotu.ID)
		require.NoError(t, err)
		assert.Equal(t, "Class 6 · B", r.View.Name)
		require.Len(t, r.TodayClasses, 1)
		require.NotNil(t, r.NextClass)
		r, err = e.pp.ChildRoutine(s.jamalCtx, s.asif.ID)
		require.NoError(t, err)
		assert.Empty(t, r.TodayClasses, "6-A has no classes")
	})

	t.Run("dashboard: first child by default, any linked child on request, their notices", func(t *testing.T) {
		_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "School-wide"})
		require.NoError(t, err)
		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "For 6-B", ClassID: ptr(s.c6), SectionID: ptr(s.sixB)})
		require.NoError(t, err)
		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "Teachers only", AudienceRoles: []string{"teacher"}})
		require.NoError(t, err)
		_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "For guardians", AudienceRoles: []string{"guardian"}})
		require.NoError(t, err)

		d, err := e.pp.Dashboard(s.jamalCtx, nil)
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-15"), d.Date)
		assert.Equal(t, "Jamal", d.Guardian.FullName)
		assert.Len(t, d.Children, 2)
		require.NotNil(t, d.StudentID)
		assert.Equal(t, s.asif.ID, *d.StudentID)
		require.NotNil(t, d.Child)
		assert.Equal(t, "Asif", d.Child.Profile.FullName)
		assert.Equal(t, "late", d.Child.TodayStatus)
		assert.Equal(t, attendance.Counts{Absent: 1, Late: 1}, d.Child.Month.Counts)

		var titles []string
		for _, n := range d.Child.Notices {
			titles = append(titles, n.Title)
		}
		assert.ElementsMatch(t, []string{"School-wide", "For 6-B", "For guardians"}, titles, "their children's sections, not teachers-only")

		d, err = e.pp.Dashboard(s.jamalCtx, &s.chotu.ID)
		require.NoError(t, err)
		assert.Equal(t, "Chotu", d.Child.Profile.FullName)
		assert.Equal(t, "present", d.Child.TodayStatus)
		assert.Len(t, d.Child.TodayClasses, 1)

		r, err := e.pp.Dashboard(s.rinaCtx, nil)
		require.NoError(t, err)
		titles = nil
		for _, n := range r.Child.Notices {
			titles = append(titles, n.Title)
		}
		assert.ElementsMatch(t, []string{"School-wide", "For guardians"}, titles, "Rina has no child in 6-B")
	})

	t.Run("a guardian sees their children's photos only", func(t *testing.T) {
		png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
		for _, id := range []uuid.UUID{s.chotu.ID, s.bina.ID} {
			_, err := e.st.SetPhoto(s.admin, id, students.PhotoUpload{ContentType: "image/png", Size: int64(len(png)), Body: bytes.NewReader(png)})
			require.NoError(t, err)
		}
		_, rc, err := e.st.OpenPhoto(s.jamalCtx, s.chotu.ID)
		require.NoError(t, err)
		b, _ := io.ReadAll(rc)
		_ = rc.Close()
		assert.Equal(t, png, b)
		_, _, err = e.st.OpenPhoto(s.jamalCtx, s.bina.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))
	})

	t.Run("a guardian whose children are all unlinked still gets a dashboard", func(t *testing.T) {
		// Give Bina a second guardian so Rina can be unlinked.
		_, err := e.st.LinkGuardian(s.ctx, s.bina.ID, students.GuardianLink{New: &students.GuardianInput{FullName: "Rashed", Phone: "01711000005"}, Relation: "father"})
		require.NoError(t, err)
		_, err = e.st.UnlinkGuardian(s.ctx, s.bina.ID, s.rina)
		require.NoError(t, err)
		d, err := e.pp.Dashboard(s.rinaCtx, nil)
		require.NoError(t, err)
		assert.Empty(t, d.Children)
		assert.Nil(t, d.Child)
		_, err = e.pp.Child(s.rinaCtx, s.bina.ID)
		assert.Equal(t, "student_not_found", errCode(t, err), "unlinked: no longer theirs")
	})
}
