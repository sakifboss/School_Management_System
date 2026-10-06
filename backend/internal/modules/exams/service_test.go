package exams_test

import (
	"context"
	"io"
	"log/slog"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func ip(v int) *int { return &v }

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

type fakeSchools struct{}

func (fakeSchools) CurrentSchool(context.Context) (exams.SchoolInfo, error) {
	return exams.SchoolInfo{Name: "ঢাকা মডেল স্কুল · Dhaka Model School", Address: "Mirpur 10, Dhaka"}, nil
}

type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	st   students.Service
	sf   staff.Service
	ex   exams.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("exams-test-secret-at-least-32-characters", 15*time.Minute)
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
	var renderer exams.PDFRenderer
	if url := os.Getenv("CHROME_URL"); url != "" {
		renderer = pdf.NewChrome(url)
	}
	e.ex = exams.NewService(exams.Deps{Pool: pool, Academics: e.ac, Students: e.st, Scope: e.sf, Schools: fakeSchools{}, PDF: renderer})
	return e
}

// school: Class 9 (sections A and B) with Bangla (70/30), English (100),
// Mathematics (70/30) and optional Higher Math (50/25/25). Three students in
// 9-A, one in 9-B. Karim (teacher, with login) teaches Math in 9-A only.
type school struct {
	id                        uuid.UUID
	ctx                       context.Context
	class                     uuid.UUID
	nineA, nineB              uuid.UUID
	bangla, english, math, hm uuid.UUID // subject ids
	a1, a2, a3, b1            uuid.UUID // enrollment ids
	teacher, admin            context.Context
	teacherID, adminID        uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "ex"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)

	sub := func(code, name, bn string, cq, cqp, mcq, mcqp, pr, prp int) uuid.UUID {
		s, err := e.ac.CreateSubject(ctx, academics.SubjectInput{
			Code: code, Name: name, NameBn: bn,
			CQ: academics.MarkPart{FullMarks: cq, PassMarks: cqp}, MCQ: academics.MarkPart{FullMarks: mcq, PassMarks: mcqp},
			Practical: academics.MarkPart{FullMarks: pr, PassMarks: prp},
		})
		require.NoError(t, err)
		return s.ID
	}
	s := school{id: sid, ctx: ctx}
	s.bangla = sub("101", "Bangla", "বাংলা", 70, 23, 30, 10, 0, 0)
	s.english = sub("107", "English", "ইংরেজি", 100, 33, 0, 0, 0, 0)
	s.math = sub("109", "Mathematics", "গণিত", 70, 23, 30, 10, 0, 0)
	s.hm = sub("126", "Higher Mathematics", "উচ্চতর গণিত", 50, 17, 25, 8, 25, 8)

	c9, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: "Class 9", NumericLevel: 9})
	require.NoError(t, err)
	s.class = c9.ID
	a, err := e.ac.CreateSection(ctx, c9.ID, academics.SectionInput{Name: "A"})
	require.NoError(t, err)
	b, err := e.ac.CreateSection(ctx, c9.ID, academics.SectionInput{Name: "B"})
	require.NoError(t, err)
	s.nineA, s.nineB = a.ID, b.ID
	_, err = e.ac.SetClassSubjects(ctx, c9.ID, []academics.ClassSubjectInput{
		{SubjectID: s.bangla}, {SubjectID: s.english}, {SubjectID: s.math}, {SubjectID: s.hm, IsOptional: true},
	})
	require.NoError(t, err)

	admit := func(name string, section uuid.UUID, roll int, phone string) uuid.UUID {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: name + " Sr", Phone: phone}, Relation: "father"}},
			Placement: students.Placement{ClassID: c9.ID, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p.Enrollments[0].ID
	}
	s.a1 = admit("Arif", a.ID, 1, "01711000001")
	s.a2 = admit("Bithi", a.ID, 2, "01711000002")
	s.a3 = admit("Chanchal", a.ID, 3, "01711000003")
	s.b1 = admit("Dalia", b.ID, 1, "01711000004")

	k, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Karim", StaffType: staff.TypeTeacher, Gender: "male"})
	require.NoError(t, err)
	k, err = e.sf.CreateAccount(ctx, k.ID, staff.AccountInput{Email: "k@" + sid.String() + ".test", Password: "Teacher@123"})
	require.NoError(t, err)
	_, err = e.sf.CreateAssignment(ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: a.ID, SubjectID: s.math})
	require.NoError(t, err)
	s.teacherID = *k.UserID
	s.teacher = as(ctx, sid, s.teacherID, exams.PermRead, exams.PermMarks, "students:read")

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.adminID = adm.ID
	s.admin = as(ctx, sid, adm.ID, exams.PermRead, exams.PermWrite, exams.PermMarks, exams.PermPublish, staff.PermAllSections, "students:read")
	return s
}

func as(ctx context.Context, sid, uid uuid.UUID, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(ctx, &pauth.Principal{UserID: uid, SchoolID: &sid, Permissions: p})
}

func subjectID(t *testing.T, ex exams.Exam, subject uuid.UUID) uuid.UUID {
	t.Helper()
	for _, s := range ex.Subjects {
		if s.SubjectID == subject {
			return s.ID
		}
	}
	t.Fatalf("subject %s not in exam", subject)
	return uuid.Nil
}

// enterAll fills every compulsory subject (and HM for a1) for all students.
func (e *env) enterAll(t *testing.T, s school, ex exams.Exam) {
	t.Helper()
	save := func(subject uuid.UUID, section uuid.UUID, rows ...exams.MarkInput) {
		_, err := e.ex.SaveMarks(s.admin, ex.ID, subjectID(t, ex, subject), section, rows)
		require.NoError(t, err)
	}
	// 9-A
	save(s.bangla, s.nineA,
		exams.MarkInput{EnrollmentID: s.a1, CQ: ip(60), MCQ: ip(25)}, // 85 A+
		exams.MarkInput{EnrollmentID: s.a2, CQ: ip(50), MCQ: ip(22)}, // 72 A
		exams.MarkInput{EnrollmentID: s.a3, CQ: ip(40), MCQ: ip(9)},  // MCQ fail -> F
	)
	save(s.english, s.nineA,
		exams.MarkInput{EnrollmentID: s.a1, CQ: ip(82)}, // A+
		exams.MarkInput{EnrollmentID: s.a2, CQ: ip(75)}, // A
		exams.MarkInput{EnrollmentID: s.a3, CQ: ip(70)}, // A
	)
	save(s.math, s.nineA,
		exams.MarkInput{EnrollmentID: s.a1, CQ: ip(62), MCQ: ip(28)}, // 90 A+
		exams.MarkInput{EnrollmentID: s.a2, CQ: ip(50), MCQ: ip(25)}, // 75 A
		exams.MarkInput{EnrollmentID: s.a3, CQ: ip(60), MCQ: ip(25)}, // 85 A+
	)
	save(s.hm, s.nineA, exams.MarkInput{EnrollmentID: s.a1, CQ: ip(30), MCQ: ip(15), Practical: ip(20)}) // 65 A- (3.50)
	// 9-B
	save(s.bangla, s.nineB, exams.MarkInput{EnrollmentID: s.b1, CQ: ip(55), MCQ: ip(20)})
	save(s.english, s.nineB, exams.MarkInput{EnrollmentID: s.b1, CQ: ip(65)})
	save(s.math, s.nineB, exams.MarkInput{EnrollmentID: s.b1, CQ: ip(45), MCQ: ip(20)})
}

func TestExams(t *testing.T) {
	e := newEnv(t)

	t.Run("creating an exam copies the class subjects", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Half Yearly", StartDate: ptrDate("2026-06-01"), EndDate: ptrDate("2026-06-15")})
		require.NoError(t, err)
		assert.Equal(t, exams.StatusDraft, ex.Status)
		assert.Equal(t, "Class 9", ex.ClassName)
		require.Len(t, ex.Subjects, 4)
		assert.Equal(t, "101", ex.Subjects[0].Code, "class display order")
		assert.Equal(t, exams.Scheme{Full: 70, Pass: 23}, ex.Subjects[0].CQ)
		hm := ex.Subjects[3]
		assert.True(t, hm.IsOptional)
		assert.Equal(t, 100, hm.FullMarks())

		_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Half Yearly"})
		assert.Contains(t, details(err), "name")
		_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Bad", StartDate: ptrDate("2026-06-10"), EndDate: ptrDate("2026-06-01")})
		assert.Contains(t, details(err), "end_date")

		empty, err := e.ac.CreateClass(s.ctx, academics.ClassInput{Name: "Class 10", NumericLevel: 10})
		require.NoError(t, err)
		_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: empty.ID, Name: "Test"})
		assert.Contains(t, details(err), "class_id", "class without subjects")

		list, err := e.ex.ListExams(s.admin, nil, &s.class)
		require.NoError(t, err)
		assert.Len(t, list, 1)
	})

	t.Run("exam subject scheme can change until marks exist", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Class Test"})
		require.NoError(t, err)
		eng := subjectID(t, ex, s.english)

		up, err := e.ex.UpdateExamSubject(s.admin, ex.ID, eng, exams.ExamSubjectInput{ExamDate: ptrDate("2026-06-03"), CQ: exams.Scheme{Full: 50, Pass: 17}})
		require.NoError(t, err)
		assert.Equal(t, 50, up.FullMarks())

		_, err = e.ex.UpdateExamSubject(s.admin, ex.ID, eng, exams.ExamSubjectInput{CQ: exams.Scheme{Full: 50, Pass: 60}})
		assert.Contains(t, details(err), "cq_pass_marks")

		_, err = e.ex.SaveMarks(s.admin, ex.ID, eng, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(40)}})
		require.NoError(t, err)
		_, err = e.ex.UpdateExamSubject(s.admin, ex.ID, eng, exams.ExamSubjectInput{CQ: exams.Scheme{Full: 100, Pass: 33}})
		assert.Equal(t, "exam_has_marks", errCode(t, err))
		_, err = e.ex.UpdateExamSubject(s.admin, ex.ID, eng, exams.ExamSubjectInput{ExamDate: ptrDate("2026-06-04"), CQ: exams.Scheme{Full: 50, Pass: 17}})
		require.NoError(t, err, "only the date changes: allowed")
		assert.Equal(t, "exam_has_marks", errCode(t, e.ex.DeleteExam(s.admin, ex.ID)))
	})

	t.Run("marks entry rules", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Half Yearly"})
		require.NoError(t, err)
		math, bangla, eng := subjectID(t, ex, s.math), subjectID(t, ex, s.bangla), subjectID(t, ex, s.english)

		grid, err := e.ex.MarksGrid(s.teacher, ex.ID, math, s.nineA)
		require.NoError(t, err)
		assert.True(t, grid.Editable)
		require.Len(t, grid.Rows, 3)
		assert.False(t, grid.Rows[0].Entered)

		grid, err = e.ex.SaveMarks(s.teacher, ex.ID, math, s.nineA, []exams.MarkInput{
			{EnrollmentID: s.a1, CQ: ip(62), MCQ: ip(28)}, {EnrollmentID: s.a2, IsAbsent: true},
		})
		require.NoError(t, err)
		assert.Equal(t, 62, *grid.Rows[0].CQ)
		assert.True(t, grid.Rows[1].IsAbsent)

		// Karim doesn't teach Bangla, and isn't in 9-B at all.
		_, err = e.ex.SaveMarks(s.teacher, ex.ID, bangla, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(50), MCQ: ip(20)}})
		assert.Equal(t, "subject_not_assigned", errCode(t, err))
		g, err := e.ex.MarksGrid(s.teacher, ex.ID, bangla, s.nineA)
		require.NoError(t, err, "he can view other subjects of his section")
		assert.False(t, g.Editable)
		_, err = e.ex.MarksGrid(s.teacher, ex.ID, math, s.nineB)
		assert.Equal(t, "section_not_assigned", errCode(t, err))

		_, err = e.ex.SaveMarks(s.admin, ex.ID, math, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(71)}})
		assert.Contains(t, details(err), "rows[0].cq", "above full marks")
		_, err = e.ex.SaveMarks(s.admin, ex.ID, eng, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(50), MCQ: ip(10)}})
		assert.Contains(t, details(err), "rows[0].mcq", "English has no MCQ")
		_, err = e.ex.SaveMarks(s.admin, ex.ID, math, s.nineA, []exams.MarkInput{{EnrollmentID: s.b1, CQ: ip(40)}})
		assert.Contains(t, details(err), "rows[0].enrollment_id", "9-B student in the 9-A grid")
		_, err = e.ex.SaveMarks(s.admin, ex.ID, math, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(1)}, {EnrollmentID: s.a1, CQ: ip(2)}})
		assert.Contains(t, details(err), "rows[1].enrollment_id")

		// Every change is audited; re-saving the same values adds nothing.
		countAudit := func() int {
			var n int
			require.NoError(t, e.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE action = 'marks.save' AND school_id = $1`, s.id).Scan(&n))
			return n
		}
		assert.Equal(t, 1, countAudit())
		_, err = e.ex.SaveMarks(s.teacher, ex.ID, math, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(62), MCQ: ip(28)}})
		require.NoError(t, err)
		assert.Equal(t, 1, countAudit(), "no change, no audit row")
		_, err = e.ex.SaveMarks(s.teacher, ex.ID, math, s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(63), MCQ: ip(28)}})
		require.NoError(t, err)
		assert.Equal(t, 2, countAudit())
	})

	t.Run("publish computes GPA, merit and locks marks", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Half Yearly"})
		require.NoError(t, err)

		_, err = e.ex.Publish(s.admin, ex.ID, false)
		assert.Equal(t, "marks_missing", errCode(t, err))
		assert.EqualValues(t, 12, details(err)["missing_total"], "4 students x 3 compulsory subjects")

		e.enterAll(t, s, ex)
		sum, err := e.ex.Publish(s.admin, ex.ID, false)
		require.NoError(t, err)
		assert.Equal(t, exams.StatusPublished, sum.Exam.Status)
		assert.Equal(t, 4, sum.Students)
		assert.Equal(t, 3, sum.Passed)
		assert.Equal(t, 1, sum.Failed)

		res, err := e.ex.SectionResults(s.admin, ex.ID, s.nineA)
		require.NoError(t, err)
		require.Len(t, res.Rows, 3)
		// a1: (5+5+5 + (3.50-2.00)) / 3 = 5.50 -> capped 5.00
		assert.Equal(t, "Arif", res.Rows[0].FullName)
		assert.Equal(t, 500, res.Rows[0].GPA)
		assert.Equal(t, 1, *res.Rows[0].MeritPosition)
		// a2: (4+4+4)/3 = 4.00
		assert.Equal(t, 400, res.Rows[1].GPA)
		assert.Equal(t, 2, *res.Rows[1].MeritPosition)
		// a3 failed Bangla MCQ -> 0.00, last
		assert.Equal(t, 0, res.Rows[2].GPA)
		assert.False(t, res.Rows[2].Passed)
		assert.Equal(t, 3, *res.Rows[2].MeritPosition)
		assert.Equal(t, 2, res.Passed)
		assert.Equal(t, 1, res.GoldenAPlus)

		ms, err := e.ex.StudentResult(s.admin, ex.ID, s.a3)
		require.NoError(t, err)
		assert.Equal(t, "F", ms.Letter)
		assert.Equal(t, 1, ms.FailedSubjects)
		assert.Equal(t, []string{"mcq"}, ms.Subjects[0].FailedParts)
		assert.Equal(t, "Class 9", ms.ClassName)
		assert.Equal(t, 3, ms.SectionSize)

		a1, err := e.ex.StudentResult(s.admin, ex.ID, s.a1)
		require.NoError(t, err)
		require.Len(t, a1.Subjects, 4, "takes the optional subject")
		assert.Equal(t, 65, a1.Subjects[3].Obtained)
		b1, err := e.ex.StudentResult(s.admin, ex.ID, s.b1)
		require.NoError(t, err)
		assert.Len(t, b1.Subjects, 3, "no optional subject entered -> not taken")

		// Locked now.
		_, err = e.ex.SaveMarks(s.admin, ex.ID, subjectID(t, ex, s.math), s.nineA, []exams.MarkInput{{EnrollmentID: s.a1, CQ: ip(1), MCQ: ip(1)}})
		assert.Equal(t, "exam_locked", errCode(t, err))
		_, err = e.ex.UpdateExam(s.admin, ex.ID, exams.ExamInput{Name: "Renamed"})
		assert.Equal(t, "exam_locked", errCode(t, err))
		_, err = e.ex.Publish(s.admin, ex.ID, false)
		assert.Equal(t, "exam_already_published", errCode(t, err))

		hist, err := e.ex.EnrollmentResults(s.admin, s.a2)
		require.NoError(t, err)
		require.Len(t, hist, 1)
		assert.Equal(t, "Half Yearly", hist[0].ExamName)
		assert.Equal(t, 400, hist[0].GPA)

		// Teachers read their own section's results only.
		_, err = e.ex.SectionResults(s.teacher, ex.ID, s.nineA)
		require.NoError(t, err)
		_, err = e.ex.SectionResults(s.teacher, ex.ID, s.nineB)
		assert.Equal(t, "section_not_assigned", errCode(t, err))
		_, err = e.ex.StudentResult(s.teacher, ex.ID, s.b1)
		assert.Equal(t, "enrollment_not_found", errCode(t, err))
	})

	t.Run("unlock is audited and allows corrections", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Annual"})
		require.NoError(t, err)
		e.enterAll(t, s, ex)
		_, err = e.ex.Publish(s.admin, ex.ID, false)
		require.NoError(t, err)

		_, err = e.ex.Unlock(s.admin, ex.ID, "x")
		assert.Contains(t, details(err), "reason")
		un, err := e.ex.Unlock(s.admin, ex.ID, "Bangla MCQ of roll 3 was entered wrong")
		require.NoError(t, err)
		assert.Equal(t, exams.StatusDraft, un.Status)
		_, err = e.ex.SectionResults(s.admin, ex.ID, s.nineA)
		assert.Equal(t, "exam_not_published", errCode(t, err))

		var reason string
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT after->>'reason' FROM audit_logs WHERE action = 'exam.unlock' AND entity_id = $1`, ex.ID).Scan(&reason))
		assert.Contains(t, reason, "Bangla MCQ")

		// Fix the mark and republish: Chanchal now passes.
		_, err = e.ex.SaveMarks(s.admin, ex.ID, subjectID(t, ex, s.bangla), s.nineA, []exams.MarkInput{{EnrollmentID: s.a3, CQ: ip(40), MCQ: ip(19)}})
		require.NoError(t, err)
		sum, err := e.ex.Publish(s.admin, ex.ID, false)
		require.NoError(t, err)
		assert.Equal(t, 4, sum.Passed)
	})

	t.Run("allow_missing treats missing marks as absent", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Model Test"})
		require.NoError(t, err)
		e.enterAll(t, s, ex)
		// Add a partially entered row: Bangla CQ only for b1 is not "complete".
		_, err = e.ex.SaveMarks(s.admin, ex.ID, subjectID(t, ex, s.bangla), s.nineB, []exams.MarkInput{{EnrollmentID: s.b1, CQ: ip(55)}})
		require.NoError(t, err)
		_, err = e.ex.Publish(s.admin, ex.ID, false)
		assert.Equal(t, "marks_missing", errCode(t, err))

		sum, err := e.ex.Publish(s.admin, ex.ID, true)
		require.NoError(t, err)
		assert.Equal(t, 2, sum.Failed, "a3 (MCQ fail) and b1 (missing MCQ = absent)")
	})

	t.Run("marksheet HTML (and PDF when Chrome is available)", func(t *testing.T) {
		s := e.newSchool(t)
		ex, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.class, Name: "Half Yearly"})
		require.NoError(t, err)
		e.enterAll(t, s, ex)
		_, err = e.ex.Publish(s.admin, ex.ID, false)
		require.NoError(t, err)

		ms, err := e.ex.StudentResult(s.admin, ex.ID, s.a1)
		require.NoError(t, err)
		html, err := exams.MarksheetHTML(ms)
		require.NoError(t, err)
		assert.Contains(t, html, "data:font/ttf;base64,", "Bangla font is embedded")
		assert.Contains(t, html, "উচ্চতর গণিত")
		assert.Contains(t, html, "5.00")
		assert.Contains(t, html, "Dhaka Model School")

		name, r, err := e.ex.MarksheetPDF(s.admin, ex.ID, s.a1)
		if os.Getenv("CHROME_URL") == "" {
			assert.Equal(t, "pdf_unavailable", errCode(t, err))
			return
		}
		require.NoError(t, err)
		assert.Equal(t, "marksheet-half-yearly-20260001.pdf", name)
		b, _ := io.ReadAll(r)
		assert.True(t, strings.HasPrefix(string(b), "%PDF-"))
	})

	t.Run("tenant isolation", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		ex, err := e.ex.CreateExam(a.admin, exams.ExamInput{ClassID: a.class, Name: "Half Yearly"})
		require.NoError(t, err)

		_, err = e.ex.GetExam(b.admin, ex.ID)
		assert.Equal(t, "exam_not_found", errCode(t, err))
		_, err = e.ex.SaveMarks(b.admin, ex.ID, ex.Subjects[0].ID, a.nineA, []exams.MarkInput{{EnrollmentID: a.a1, CQ: ip(1)}})
		assert.Equal(t, "exam_not_found", errCode(t, err))
		_, err = e.ex.Publish(b.admin, ex.ID, true)
		assert.Equal(t, "exam_not_found", errCode(t, err))
		_, err = e.ex.CreateExam(b.admin, exams.ExamInput{ClassID: a.class, Name: "Steal"})
		assert.Contains(t, details(err), "class_id")
		list, err := e.ex.ListExams(b.admin, nil, nil)
		require.NoError(t, err)
		assert.Empty(t, list)
	})
}

func TestRankMerit(t *testing.T) {
	keys := []exams.MeritKey{
		{Passed: true, GPA: 450, Total: 400},
		{Passed: false, GPA: 0, Total: 500}, // failed: after every passer
		{Passed: true, GPA: 500, Total: 380},
		{Passed: true, GPA: 450, Total: 400}, // tie with the first
		{Passed: true, GPA: 450, Total: 390},
	}
	assert.Equal(t, []int{2, 5, 1, 2, 4}, exams.RankMerit(keys))
	assert.Empty(t, exams.RankMerit(nil))
}

func ptrDate(s string) *time.Time {
	d := day(s)
	return &d
}
