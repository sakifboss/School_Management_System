package dashboard_test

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
	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/dashboard"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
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

type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	st   students.Service
	sf   staff.Service
	att  attendance.Service
	ex   exams.Service
	fs   fees.Service
	ns   notices.Service
	ev   events.Service
	tt   timetable.Service
	dash dashboard.Service
}

// newEnv wires the real services together, as cmd/api does.
func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("dashboard-test-secret-at-least-32-chars", 15*time.Minute)
	require.NoError(t, err)
	clock := func() time.Time { return now }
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
	e.att = attendance.NewService(pool, e.ac, e.st, e.sf, attendance.WithClock(clock))
	e.ex = exams.NewService(exams.Deps{Pool: pool, Academics: e.ac, Students: e.st, Scope: e.sf})
	e.fs = fees.NewService(fees.Deps{Pool: pool, Academics: e.ac, Students: e.st, Now: clock})
	e.ns = notices.NewService(notices.Deps{Pool: pool, Academics: e.ac, Scope: e.sf, Store: store, Now: clock})
	e.ev = events.NewService(events.Deps{Pool: pool, Now: clock})
	e.tt = timetable.NewService(timetable.Deps{Pool: pool, Academics: e.ac, Staff: e.sf})
	e.dash = newDashboard(e, clock)
	return e
}

// newDashboard builds the dashboard over e's services with its own clock.
func newDashboard(e *env, clock func() time.Time) dashboard.Service {
	return dashboard.NewService(dashboard.Deps{
		Academics: e.ac, Events: e.ev, Activity: activity.NewService(e.pool, e.auth),
		Students: e.st, Staff: e.sf, Attendance: e.att, Exams: e.ex, Fees: e.fs, Notices: e.ns,
		Timetable: e.tt, Now: clock,
	})
}

func principal(ctx context.Context, sid, uid uuid.UUID, roles []string, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(ctx, &pauth.Principal{UserID: uid, SchoolID: &sid, Roles: roles, Permissions: p})
}

// school: 2026; Class 6 (A: Asif, Bina; B: Chotu), Class 7 (A: Dipu);
// teacher Karim is class teacher of 6-A; tuition 1,000 for Class 6.
type school struct {
	id                         uuid.UUID
	ctx                        context.Context
	c6, c7, sixA               uuid.UUID
	asif, bina                 uuid.UUID
	admin, teacher, accountant context.Context
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "da"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)
	s := school{id: sid, ctx: ctx}
	mk := func(name string, level int, sections ...string) (uuid.UUID, []uuid.UUID) {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, n := range sections {
			sec, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: n})
			require.NoError(t, err)
			ids = append(ids, sec.ID)
		}
		return c.ID, ids
	}
	var secs, seven []uuid.UUID
	s.c6, secs = mk("Class 6", 6, "A", "B")
	s.sixA = secs[0]
	s.c7, seven = mk("Class 7", 7, "A")
	// Exams need class subjects.
	bangla, err := e.ac.CreateSubject(ctx, academics.SubjectInput{Code: "101", Name: "Bangla", CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}})
	require.NoError(t, err)
	for _, c := range []uuid.UUID{s.c6, s.c7} {
		_, err = e.ac.SetClassSubjects(ctx, c, []academics.ClassSubjectInput{{SubjectID: bangla.ID}})
		require.NoError(t, err)
	}
	admit := func(name string, class, section uuid.UUID, roll int, phone string) uuid.UUID {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: name + " Sr", Phone: phone}, Relation: "father"}},
			Placement: students.Placement{ClassID: class, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p.Enrollments[0].ID
	}
	s.asif = admit("Asif", s.c6, s.sixA, 1, "01711000001")
	s.bina = admit("Bina", s.c6, s.sixA, 2, "01711000002")
	admit("Chotu", s.c6, secs[1], 1, "01711000003")
	admit("Dipu", s.c7, seven[0], 1, "01711000004")

	k, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Karim", StaffType: staff.TypeTeacher, Gender: "male"})
	require.NoError(t, err)
	k, err = e.sf.CreateAccount(ctx, k.ID, staff.AccountInput{Email: "k@" + sid.String() + ".test", Password: "Teacher@123"})
	require.NoError(t, err)
	_, err = e.sf.SetClassTeacher(ctx, s.sixA, k.ID, nil)
	require.NoError(t, err)
	s.teacher = principal(ctx, sid, *k.UserID, []string{"teacher"}, notices.PermRead, attendance.PermRead, attendance.PermWrite, events.PermRead)

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.admin = principal(ctx, sid, adm.ID, []string{"school_admin"}, staff.PermAllSections, notices.PermRead, notices.PermWrite,
		events.PermRead, events.PermWrite, activity.PermRead)
	acc, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "c@" + sid.String() + ".test", Password: "Account@123", FullName: "Accountant", Roles: []string{"accountant"}})
	require.NoError(t, err)
	s.accountant = principal(ctx, sid, acc.ID, []string{"accountant"}, staff.PermAllSections, notices.PermRead, events.PermRead)
	return s
}

func TestDashboards(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)
	const taka = 100

	// Activity "today": 6-A attendance, two exams, March invoices and one
	// payment, and two notices.
	_, err := e.att.Mark(s.teacher, s.sixA, now, []attendance.RecordInput{
		{EnrollmentID: s.asif, Status: "present"}, {EnrollmentID: s.bina, Status: "absent"},
	})
	require.NoError(t, err)
	_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c6, Name: "Half Yearly"})
	require.NoError(t, err)
	_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c7, Name: "Half Yearly"})
	require.NoError(t, err)
	head, err := e.fs.CreateFeeHead(s.admin, fees.FeeHeadInput{Name: "Tuition Fee"})
	require.NoError(t, err)
	_, err = e.fs.CreateFeeStructure(s.admin, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: head.ID, AmountPoisha: 1000 * taka, Frequency: fees.Monthly})
	require.NoError(t, err)
	_, err = e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
	require.NoError(t, err)
	march := day("2026-03-01")
	invs, _, err := e.fs.ListInvoices(s.admin, fees.InvoiceFilter{Month: &march, EnrollmentID: &s.asif}, httpx.Page{Page: 1, PageSize: 5})
	require.NoError(t, err)
	require.Len(t, invs, 1)
	_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: invs[0].ID, AmountPoisha: 1000 * taka})
	require.NoError(t, err)
	_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "Sports day"})
	require.NoError(t, err)
	_, err = e.ns.CreateNotice(s.admin, notices.NoticeInput{Title: "Close the March books", AudienceRoles: []string{"accountant"}})
	require.NoError(t, err)
	// Calendar: one event over, one for everyone, one for accountants only.
	for _, in := range []events.Input{
		{Title: "Language Day", Category: "holiday", StartDate: day("2026-02-21")},
		{Title: "Annual sports", Category: "sports", StartDate: day("2026-03-20")},
		{Title: "Audit week", Category: "meeting", StartDate: day("2026-03-16"), EndDate: day("2026-03-18"), AudienceRoles: []string{"accountant"}},
	} {
		_, err = e.ev.CreateEvent(s.admin, in)
		require.NoError(t, err)
	}

	t.Run("admin", func(t *testing.T) {
		d, err := e.dash.Admin(s.admin, dashboard.AdminOptions{})
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-15"), d.Date)
		assert.EqualValues(t, 4, d.ActiveStudents)
		assert.EqualValues(t, 1, d.ActiveStaff)
		assert.EqualValues(t, 1, d.Teachers)
		assert.EqualValues(t, 0, d.OtherStaff)
		assert.EqualValues(t, 2, d.Classes)
		assert.EqualValues(t, 3, d.Sections)
		assert.EqualValues(t, 1, d.Subjects)

		// Default fee period: this month so far.
		assert.Equal(t, march, d.FeesPeriod.From)
		assert.Equal(t, day("2026-03-15"), d.FeesPeriod.To)
		assert.Equal(t, 1, d.FeesPeriod.Count)
		assert.EqualValues(t, 1000*taka, d.FeesPeriod.AmountPoisha)

		// The admin manages events: sees the accountants' one too, earliest first.
		require.Len(t, d.Events, 2)
		assert.Equal(t, "Audit week", d.Events[0].Title)
		assert.Equal(t, "Annual sports", d.Events[1].Title)

		// Recent activity: newest first, with who did it and a label.
		require.NotEmpty(t, d.Activity)
		assert.Equal(t, "event.create", d.Activity[0].Action)
		assert.Equal(t, "Audit week", d.Activity[0].Details["title"])
		assert.Equal(t, "Admin", d.Activity[0].ActorName)
		assert.LessOrEqual(t, len(d.Activity), dashboard.RecentActivity)
		var pay *activity.Item
		for i := range d.Activity {
			if d.Activity[i].Action == "payment.create" {
				pay = &d.Activity[i]
			}
		}
		require.NotNil(t, pay, "the payment is among the latest changes")
		assert.EqualValues(t, 1000*taka, pay.Details["amount_poisha"])
		assert.NotEmpty(t, pay.Details["receipt_no"])

		a := d.Attendance
		assert.Equal(t, 3, a.Sections)
		assert.Equal(t, 1, a.SectionsMarked)
		assert.Equal(t, 4, a.Enrolled)
		assert.Equal(t, attendance.Counts{Present: 1, Absent: 1}, a.Counts)
		assert.Equal(t, 2, a.Unmarked)
		require.NotNil(t, a.Percentage)
		assert.InDelta(t, 50.0, *a.Percentage, 0.001)

		f := d.Fees
		assert.Equal(t, march, f.Month)
		assert.EqualValues(t, 3, f.ThisMonth.Invoices)
		assert.EqualValues(t, 3000*taka, f.ThisMonth.TotalPoisha)
		assert.EqualValues(t, 2000*taka, f.ThisMonth.DuePoisha)
		assert.EqualValues(t, 2, f.Outstanding.Invoices)
		assert.EqualValues(t, 2000*taka, f.Outstanding.DuePoisha)
		assert.Equal(t, 1, f.CollectedToday.Count)
		assert.EqualValues(t, 1000*taka, f.CollectedToday.AmountPoisha)
		assert.EqualValues(t, 1000*taka, f.CollectedMonth.AmountPoisha)
		require.Len(t, f.RecentPayments, 1)
		assert.Equal(t, "Asif", f.RecentPayments[0].Student.FullName)

		assert.Equal(t, 2, d.ExamsDraft)
		assert.Zero(t, d.ExamsPublished)
		require.Len(t, d.Notices, 1, "the admin's own board: not the accountants' notice")
		assert.Equal(t, "Sports day", d.Notices[0].Title)
	})

	t.Run("admin fee period", func(t *testing.T) {
		feb, endFeb := day("2026-02-01"), day("2026-02-28")
		d, err := e.dash.Admin(s.admin, dashboard.AdminOptions{From: &feb, To: &endFeb})
		require.NoError(t, err)
		assert.Equal(t, feb, d.FeesPeriod.From)
		assert.Zero(t, d.FeesPeriod.Count)
		assert.Zero(t, d.FeesPeriod.AmountPoisha)

		_, err = e.dash.Admin(s.admin, dashboard.AdminOptions{From: &feb})
		assert.Contains(t, httpx.AsAppError(err).Details, "from", "both or neither")
		_, err = e.dash.Admin(s.admin, dashboard.AdminOptions{From: &endFeb, To: &feb})
		assert.Contains(t, httpx.AsAppError(err).Details, "to")
		long := day("2027-03-01")
		_, err = e.dash.Admin(s.admin, dashboard.AdminOptions{From: &feb, To: &long})
		assert.Contains(t, httpx.AsAppError(err).Details, "to", "at most a year")
	})

	t.Run("teacher", func(t *testing.T) {
		d, err := e.dash.Teacher(s.teacher)
		require.NoError(t, err)
		assert.Equal(t, "Karim", d.Staff.FullName)
		require.Len(t, d.Sections, 1, "only 6-A")
		sec := d.Sections[0]
		assert.Equal(t, "Class 6", sec.ClassName)
		assert.Equal(t, "A", sec.SectionName)
		assert.True(t, sec.ClassTeacher)
		assert.True(t, sec.Marked)
		assert.Equal(t, 2, sec.Enrolled)
		assert.Empty(t, d.Subjects)
		require.Len(t, d.DraftExams, 1, "Class 6 only")
		assert.Equal(t, s.c6, d.DraftExams[0].ClassID)
		require.Len(t, d.Notices, 1)
		require.Len(t, d.Events, 1, "not the accountants' event")
		assert.Equal(t, "Annual sports", d.Events[0].Title)

		_, err = e.dash.Teacher(s.accountant)
		assert.Equal(t, "not_staff", httpx.AsAppError(err).Code)
	})

	t.Run("accountant", func(t *testing.T) {
		d, err := e.dash.Accountant(s.accountant)
		require.NoError(t, err)
		assert.EqualValues(t, 1000*taka, d.Fees.CollectedToday.AmountPoisha)
		assert.EqualValues(t, 1000*taka, d.Fees.CollectedToday.ByMethod[fees.MethodCash])
		assert.EqualValues(t, 2000*taka, d.Fees.Outstanding.DuePoisha)
		assert.Len(t, d.Notices, 2, "everyone + accountants")
		assert.Len(t, d.Events, 2, "everyone + accountants")
	})

	t.Run("new school without an active year still loads", func(t *testing.T) {
		sid := testutil.CreateSchool(t, e.pool, "dn"+uuid.NewString()[:8])
		adm, err := e.auth.CreateUser(testutil.SchoolCtx(sid), authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
		require.NoError(t, err)
		ctx := principal(testutil.SchoolCtx(sid), sid, adm.ID, []string{"school_admin"}, staff.PermAllSections, notices.PermRead, notices.PermWrite)
		d, err := e.dash.Admin(ctx, dashboard.AdminOptions{})
		require.NoError(t, err)
		assert.Zero(t, d.ActiveStudents)
		assert.Zero(t, d.Classes)
		assert.Empty(t, d.Events, "no events:read")
		assert.Nil(t, d.Activity, "no audit:read")
		assert.Zero(t, d.Attendance.Sections)
		assert.Nil(t, d.Attendance.Percentage)
		assert.Zero(t, d.Fees.ThisMonth.Invoices)
		assert.Empty(t, d.Notices)
	})
}
