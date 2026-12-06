package studentportal_test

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
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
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
	sp   studentportal.Service
}

// newEnv wires the real services as app.go does, including the scope that
// gives a student their own section.
func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("student-panel-test-secret-at-least-32", 15*time.Minute)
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
	return e
}

func principal(ctx context.Context, sid, uid uuid.UUID, roles []string, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(ctx, &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: roles, Permissions: p})
}

// studentPerms is what the seeded student role has.
var studentPerms = []string{studentportal.PermStudent, events.PermRead, "school:read"}

// school: 2026 (active, Jan-Dec); Class 6 A (Asif roll 1, Bina roll 2) and
// B (Chotu); teacher Karim teaches Bangla in 6-A. Asif and Bina have logins.
type school struct {
	id                uuid.UUID
	ctx               context.Context
	year              academics.AcademicYear
	c6, sixA, sixB    uuid.UUID
	asif, bina, chotu students.Profile
	asifCtx, binaCtx  context.Context
	teacher, admin    context.Context
	karim             staff.Staff
	bangla            uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "sp"+uuid.NewString()[:8])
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
	s := school{id: sid, ctx: ctx, year: y, c6: c.ID, sixA: a.ID, sixB: b.ID, bangla: bangla.ID}

	admit := func(name string, section uuid.UUID, roll int, phone string) students.Profile {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male", DateOfBirth: ptr(day("2014-05-01"))},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: name + " Sr", Phone: phone}, Relation: "father"}},
			Placement: students.Placement{ClassID: c.ID, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p
	}
	s.asif = admit("Asif", a.ID, 1, "01711000001")
	s.bina = admit("Bina", a.ID, 2, "01711000002")
	s.chotu = admit("Chotu", b.ID, 1, "01711000003")

	login := func(p students.Profile, email string) context.Context {
		st, err := e.st.CreateAccount(ctx, p.ID, students.AccountInput{Email: email + "@" + sid.String() + ".test", Password: "Student@123"})
		require.NoError(t, err)
		require.NotNil(t, st.UserID)
		return principal(ctx, sid, *st.UserID, []string{students.RoleStudent}, studentPerms...)
	}
	s.asifCtx = login(s.asif, "asif")
	s.binaCtx = login(s.bina, "bina")

	k, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Karim", StaffType: staff.TypeTeacher, Gender: "male"})
	require.NoError(t, err)
	k, err = e.sf.CreateAccount(ctx, k.ID, staff.AccountInput{Email: "k@" + sid.String() + ".test", Password: "Teacher@123"})
	require.NoError(t, err)
	_, err = e.sf.CreateAssignment(ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: a.ID, SubjectID: bangla.ID})
	require.NoError(t, err)
	s.karim = k
	s.teacher = principal(ctx, sid, *k.UserID, []string{"teacher"}, attendance.PermRead, attendance.PermWrite, notices.PermRead)

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.admin = principal(ctx, sid, adm.ID, []string{"school_admin"}, staff.PermAllSections, students.PermRead, students.PermWrite,
		attendance.PermRead, attendance.PermWrite, attendance.PermEditPast,
		notices.PermRead, notices.PermWrite, events.PermRead, events.PermWrite)
	return s
}

func ptr[T any](v T) *T { return &v }

func TestStudentLogins(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	t.Run("a login links the student; a second one is refused; an audit row is written", func(t *testing.T) {
		got, err := e.st.CurrentStudent(s.asifCtx)
		require.NoError(t, err)
		assert.Equal(t, s.asif.ID, got.ID)

		_, err = e.st.CreateAccount(s.ctx, s.asif.ID, students.AccountInput{Email: "again@x.test", Password: "Student@123"})
		assert.Equal(t, "account_exists", errCode(t, err))

		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_logs WHERE action = 'student.account_create' AND entity_id = $1`, s.asif.ID).Scan(&n))
		assert.Equal(t, 1, n)

		// The login gets the student role (and through it portal:student).
		p, err := e.auth.LoadPrincipal(s.ctx, *got.UserID, &s.id)
		require.NoError(t, err)
		assert.Equal(t, []string{"student"}, p.Roles)
		assert.True(t, p.Has(studentportal.PermStudent))
		assert.False(t, p.Has(students.PermRead), "a student can't list students")
	})

	t.Run("the email must be free; only active students get a login", func(t *testing.T) {
		_, err := e.st.CreateAccount(s.ctx, s.chotu.ID, students.AccountInput{Email: "asif@" + s.id.String() + ".test", Password: "Student@123"})
		assert.Equal(t, "email_taken", errCode(t, err))

		in := students.StudentInput{FullName: "Chotu", Gender: "male", Status: students.StatusTransferred}
		_, err = e.st.UpdateStudent(s.ctx, s.chotu.ID, in)
		require.NoError(t, err)
		_, err = e.st.CreateAccount(s.ctx, s.chotu.ID, students.AccountInput{Email: "chotu@x.test", Password: "Student@123"})
		assert.Equal(t, "validation_failed", errCode(t, err))
	})

	t.Run("a login without a student record is not a student", func(t *testing.T) {
		_, err := e.st.CurrentStudent(s.teacher)
		assert.Equal(t, "not_student", errCode(t, err))
		_, err = e.sp.Dashboard(s.teacher)
		assert.Equal(t, "not_student", errCode(t, err))
	})
}

func TestStudentPhotos(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	png := append([]byte("\x89PNG\r\n\x1a\n"), bytes.Repeat([]byte{0}, 64)...)
	up := func(ct string) students.PhotoUpload {
		return students.PhotoUpload{ContentType: ct, Size: int64(len(png)), Body: bytes.NewReader(png)}
	}

	got, err := e.st.SetPhoto(s.admin, s.asif.ID, up("image/png"))
	require.NoError(t, err)
	require.NotNil(t, got.PhotoKey)
	assert.Contains(t, *got.PhotoKey, "schools/"+s.id.String()+"/students/"+s.asif.ID.String()+"/")

	_, err = e.st.SetPhoto(s.admin, s.asif.ID, up("application/pdf"))
	assert.Equal(t, "validation_failed", errCode(t, err))

	read := func(ctx context.Context, id uuid.UUID) error {
		ct, rc, err := e.st.OpenPhoto(ctx, id)
		if err != nil {
			return err
		}
		defer func() { _ = rc.Close() }()
		b, _ := io.ReadAll(rc)
		assert.Equal(t, "image/png", ct)
		assert.Equal(t, png, b)
		return nil
	}
	require.NoError(t, read(s.asifCtx, s.asif.ID), "own photo")
	require.NoError(t, read(s.admin, s.asif.ID), "office")
	assert.Equal(t, "student_not_found", errCode(t, read(s.binaCtx, s.asif.ID)), "a classmate can't")
	assert.Equal(t, "photo_not_found", errCode(t, read(s.binaCtx, s.bina.ID)))

	gone, err := e.st.DeletePhoto(s.admin, s.asif.ID)
	require.NoError(t, err)
	assert.Nil(t, gone.PhotoKey)
	assert.Equal(t, "photo_not_found", errCode(t, read(s.asifCtx, s.asif.ID)))
}

func TestStudentPanel(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	t.Run("profile: own record, this year's class and roll, guardians", func(t *testing.T) {
		p, err := e.sp.Profile(s.asifCtx)
		require.NoError(t, err)
		assert.Equal(t, "Asif", p.FullName)
		require.NotNil(t, p.Enrollment)
		assert.Equal(t, "Class 6", p.Enrollment.ClassName)
		assert.Equal(t, "A", p.Enrollment.SectionName)
		assert.Equal(t, 1, p.Enrollment.Roll)
		assert.Equal(t, "2026", p.Enrollment.AcademicYearName)
		require.Len(t, p.Guardians, 1)
		assert.Equal(t, "Asif Sr", p.Guardians[0].FullName)
		assert.Empty(t, p.Documents, "office documents stay with the office")

		b, err := e.sp.Profile(s.binaCtx)
		require.NoError(t, err)
		assert.Equal(t, "Bina", b.FullName, "each login sees only its own record")
	})

	// Register: 6-A on 1, 2, 3 and 15 March; Asif absent on the 2nd, late on the 15th.
	for _, d := range []struct {
		date string
		asif string
	}{{"2026-03-01", "present"}, {"2026-03-02", "absent"}, {"2026-03-03", "present"}, {"2026-03-15", "late"}} {
		_, err := e.att.Mark(s.admin, s.sixA, day(d.date), []attendance.RecordInput{
			{EnrollmentID: s.asif.Enrollments[0].ID, Status: d.asif},
			{EnrollmentID: s.bina.Enrollments[0].ID, Status: "present"},
		})
		require.NoError(t, err)
	}
	_, err := e.att.Mark(s.admin, s.sixA, day("2026-02-10"), []attendance.RecordInput{
		{EnrollmentID: s.asif.Enrollments[0].ID, Status: "present"},
	})
	require.NoError(t, err)

	t.Run("attendance: a month's days and counts, plus the year so far", func(t *testing.T) {
		a, err := e.sp.Attendance(s.asifCtx, time.Time{}) // this month
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-01"), a.Month)
		assert.Equal(t, day("2026-03-15"), a.To, "up to today")
		require.Len(t, a.Days, 4)
		assert.Equal(t, "absent", a.Days[1].Status)
		assert.Equal(t, attendance.Counts{Present: 2, Absent: 1, Late: 1}, a.Counts)
		assert.Equal(t, attendance.Counts{Present: 3, Absent: 1, Late: 1}, a.Year.Counts, "February too")
		assert.Equal(t, "2026", a.YearName)

		feb, err := e.sp.Attendance(s.asifCtx, day("2026-02-01"))
		require.NoError(t, err)
		assert.Equal(t, attendance.Counts{Present: 1}, feb.Counts)

		future, err := e.sp.Attendance(s.asifCtx, day("2026-05-01"))
		require.NoError(t, err)
		assert.Empty(t, future.Days)
		assert.True(t, future.From.IsZero(), "nothing to count yet")

		before, err := e.sp.Attendance(s.asifCtx, day("2025-12-01"))
		require.NoError(t, err)
		assert.Empty(t, before.Days, "before the academic year")
	})

	t.Run("routine: the section's week, today's classes and the next one", func(t *testing.T) {
		_, err := e.sp.Routine(s.asifCtx)
		require.NoError(t, err, "no periods yet is an empty routine, not an error")

		period := func(name string, start int) uuid.UUID {
			p, err := e.tt.CreatePeriod(s.admin, timetable.PeriodInput{Name: name, StartMinute: start, EndMinute: start + 45})
			require.NoError(t, err)
			return p.ID
		}
		first, third := period("1st period", 8*60), period("3rd period", 11*60+30)
		for _, slot := range []struct {
			day string
			p   uuid.UUID
		}{{"sun", first}, {"sun", third}, {"mon", first}} {
			_, err := e.tt.CreateEntry(s.admin, timetable.EntryInput{Day: slot.day, PeriodID: slot.p, SectionID: s.sixA, SubjectID: s.bangla, StaffID: s.karim.ID})
			require.NoError(t, err)
		}

		r, err := e.sp.Routine(s.asifCtx)
		require.NoError(t, err)
		assert.Equal(t, "Class 6 · A", r.View.Name)
		assert.Len(t, r.View.Entries, 3)
		require.Len(t, r.TodayClasses, 2, "Sunday")
		assert.Equal(t, "Karim", r.TodayClasses[0].StaffName)
		require.NotNil(t, r.NextClass)
		assert.Equal(t, day("2026-03-15"), r.NextClass.Date)
		assert.Equal(t, third, r.NextClass.Entry.PeriodID, "11:30 is after 11:00")

		_, err = e.sp.Routine(principal(s.ctx, s.id, uuid.New(), []string{"student"}, studentPerms...))
		assert.Equal(t, "not_student", errCode(t, err))
	})

	t.Run("dashboard: who, attendance, today's classes, own-section notices, events", func(t *testing.T) {
		mk := func(title string, section *uuid.UUID, roles ...string) {
			_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: title, SectionID: section, ClassID: ptr(s.c6), AudienceRoles: roles})
			require.NoError(t, err)
		}
		_, err := e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "School-wide"})
		require.NoError(t, err)
		mk("For 6-A", ptr(s.sixA))
		mk("For 6-B", ptr(s.sixB))
		mk("6-A teachers only", ptr(s.sixA), "teacher")
		_, err = e.ev.CreateEvent(s.admin, events.Input{Title: "Sports Day", Category: "sports", StartDate: day("2026-03-20")})
		require.NoError(t, err)

		d, err := e.sp.Dashboard(s.asifCtx)
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-15"), d.Date)
		assert.Equal(t, "Asif", d.Profile.FullName)
		require.NotNil(t, d.Enrollment)
		assert.Equal(t, 1, d.Enrollment.Roll)
		assert.Equal(t, attendance.Counts{Present: 2, Absent: 1, Late: 1}, d.Month.Counts)
		assert.Equal(t, attendance.Counts{Present: 3, Absent: 1, Late: 1}, d.Year.Counts)
		assert.Equal(t, "late", d.TodayStatus, "marked late today")
		assert.Len(t, d.TodayClasses, 2)
		require.NotNil(t, d.NextClass)

		var titles []string
		for _, n := range d.Notices {
			titles = append(titles, n.Title)
		}
		assert.ElementsMatch(t, []string{"School-wide", "For 6-A"}, titles, "not 6-B's, not teachers-only")
		require.Len(t, d.Events, 1)
		assert.Equal(t, "Sports Day", d.Events[0].Title)
	})

	t.Run("not enrolled this year: profile and dashboard still work, the rest says not_enrolled", func(t *testing.T) {
		y27, err := e.ac.CreateAcademicYear(s.ctx, academics.AcademicYearInput{Name: "2027", StartDate: day("2027-01-01"), EndDate: day("2027-12-31")})
		require.NoError(t, err)
		_, err = e.ac.ActivateAcademicYear(s.ctx, y27.ID)
		require.NoError(t, err)

		p, err := e.sp.Profile(s.asifCtx)
		require.NoError(t, err)
		assert.Nil(t, p.Enrollment)
		d, err := e.sp.Dashboard(s.asifCtx)
		require.NoError(t, err)
		assert.Nil(t, d.Enrollment)
		assert.Empty(t, d.TodayClasses)
		_, err = e.sp.Attendance(s.asifCtx, time.Time{})
		assert.Equal(t, "not_enrolled", errCode(t, err))
		_, err = e.sp.Routine(s.asifCtx)
		assert.Equal(t, "not_enrolled", errCode(t, err))
	})
}
