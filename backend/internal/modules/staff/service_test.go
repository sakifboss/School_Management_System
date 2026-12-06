package staff_test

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
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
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

func ptr[T any](v T) *T { return &v }

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

// env wires every module like main.go does.
type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	st   students.Service
	sf   staff.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	tokens, err := pauth.NewTokenIssuer("staff-test-secret-at-least-32-chars!!", 15*time.Minute)
	require.NoError(t, err)
	authSvc := authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: pauth.NewPasswordHasher(bcrypt.MinCost), Tokens: tokens,
		Notifier: authmod.ConsoleNotifier{Log: slog.New(slog.NewTextHandler(io.Discard, nil))},
		Config:   authmod.Config{RefreshTTL: time.Hour, ResetTTL: time.Hour},
		Logger:   slog.New(slog.NewTextHandler(io.Discard, nil)),
	})
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)

	e := &env{pool: pool, auth: authSvc}
	e.ac = academics.NewService(pool, academics.WithUsageChecker(academics.UsageFuncs{
		Section: func(ctx context.Context, id uuid.UUID) (bool, error) {
			if used, err := e.st.SectionInUse(ctx, id); err != nil || used {
				return used, err
			}
			return e.sf.SectionInUse(ctx, id)
		},
		Year: func(ctx context.Context, id uuid.UUID) (bool, error) { return e.st.AcademicYearInUse(ctx, id) },
	}))
	e.sf = staff.NewService(pool, e.ac, authSvc, staff.WithStore(storage.NewDB(pool)))
	e.st = students.NewService(pool, e.ac, store, students.WithSectionScope(e.sf))
	return e
}

type school struct {
	id                    uuid.UUID
	ctx                   context.Context // no principal: unrestricted (like seed/admin tooling)
	year                  academics.AcademicYear
	c6, c9                academics.Class
	c6A, c6B, c9A         uuid.UUID
	math, science, bangla uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "sf"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)

	sub := func(code, name string) uuid.UUID {
		s, err := e.ac.CreateSubject(ctx, academics.SubjectInput{Code: code, Name: name, CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}})
		require.NoError(t, err)
		return s.ID
	}
	sc := school{id: sid, ctx: ctx, year: y}
	sc.math, sc.science, sc.bangla = sub("109", "Mathematics"), sub("127", "Science"), sub("101", "Bangla")

	mk := func(name string, level int, subjects []uuid.UUID, sections ...string) (academics.Class, []uuid.UUID) {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, n := range sections {
			s, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: n})
			require.NoError(t, err)
			ids = append(ids, s.ID)
		}
		var list []academics.ClassSubjectInput
		for _, s := range subjects {
			list = append(list, academics.ClassSubjectInput{SubjectID: s})
		}
		_, err = e.ac.SetClassSubjects(ctx, c.ID, list)
		require.NoError(t, err)
		return c, ids
	}
	var secs []uuid.UUID
	sc.c6, secs = mk("Class 6", 6, []uuid.UUID{sc.math, sc.bangla}, "A", "B")
	sc.c6A, sc.c6B = secs[0], secs[1]
	sc.c9, secs = mk("Class 9", 9, []uuid.UUID{sc.math, sc.science, sc.bangla}, "A")
	sc.c9A = secs[0]
	return sc
}

func (e *env) newStaff(t *testing.T, s school, code, name, typ string) staff.Staff {
	t.Helper()
	st, err := e.sf.CreateStaff(s.ctx, staff.StaffInput{EmployeeCode: code, FullName: name, StaffType: typ, Gender: "male"})
	require.NoError(t, err)
	return st
}

// as returns a context for a logged-in user of the school.
func as(s school, userID uuid.UUID, perms ...string) context.Context {
	p := slices.Clone(perms)
	slices.Sort(p)
	return pauth.WithPrincipal(s.ctx, &pauth.Principal{UserID: userID, SchoolID: &s.id, Permissions: p})
}

func TestStaffService(t *testing.T) {
	e := newEnv(t)

	t.Run("staff CRUD", func(t *testing.T) {
		s := e.newSchool(t)
		in := staff.StaffInput{
			EmployeeCode: "T-001", FullName: "Karim Hossain", FullNameBn: "করিম হোসেন", StaffType: staff.TypeTeacher,
			Designation: "Assistant Teacher", Gender: "male", Phone: "01700000001", JoiningDate: ptr(day("2020-01-01")),
		}
		k, err := e.sf.CreateStaff(s.ctx, in)
		require.NoError(t, err)
		assert.Equal(t, staff.StatusActive, k.Status)
		assert.Nil(t, k.UserID)

		_, err = e.sf.CreateStaff(s.ctx, in)
		assert.Contains(t, details(err), "employee_code")

		_, err = e.sf.CreateStaff(s.ctx, staff.StaffInput{EmployeeCode: "X", FullName: "", StaffType: "wizard", Gender: "x"})
		for _, f := range []string{"full_name", "staff_type", "gender"} {
			assert.Contains(t, details(err), f)
		}

		e.newStaff(t, s, "A-001", "Nasrin Akter", staff.TypeAccountant)
		e.newStaff(t, s, "T-002", "Shirin Sultana", staff.TypeTeacher)

		list, total, err := e.sf.ListStaff(s.ctx, staff.StaffFilter{StaffType: staff.TypeTeacher}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Equal(t, "Karim Hossain", list[0].FullName, "ordered by name")

		found, _, err := e.sf.ListStaff(s.ctx, staff.StaffFilter{Search: "করিম"}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.Len(t, found, 1)

		in.Status = staff.StatusOnLeave
		in.Designation = "Senior Teacher"
		up, err := e.sf.UpdateStaff(s.ctx, k.ID, in)
		require.NoError(t, err)
		assert.Equal(t, staff.StatusOnLeave, up.Status)
		assert.Equal(t, "Senior Teacher", up.Designation)

		require.NoError(t, e.sf.DeleteStaff(s.ctx, k.ID))
		_, err = e.sf.GetStaff(s.ctx, k.ID)
		assert.Equal(t, "staff_not_found", errCode(t, err))
	})

	t.Run("login accounts", func(t *testing.T) {
		s := e.newSchool(t)
		k := e.newStaff(t, s, "T-1", "Karim", staff.TypeTeacher)

		withLogin, err := e.sf.CreateAccount(s.ctx, k.ID, staff.AccountInput{Email: "karim@" + s.id.String()[:8] + ".test", Password: "Teacher@123"})
		require.NoError(t, err)
		require.NotNil(t, withLogin.UserID)

		p, err := e.auth.LoadPrincipal(s.ctx, *withLogin.UserID, &s.id)
		require.NoError(t, err)
		assert.Equal(t, []string{"teacher"}, p.Roles)

		_, err = e.sf.CreateAccount(s.ctx, k.ID, staff.AccountInput{Email: "again@x.test", Password: "Teacher@123"})
		assert.Equal(t, "account_exists", errCode(t, err))

		peon := e.newStaff(t, s, "S-1", "Rahim", staff.TypeSupport)
		_, err = e.sf.CreateAccount(s.ctx, peon.ID, staff.AccountInput{Email: "peon@x.test", Password: "Support@123"})
		assert.Contains(t, details(err), "staff_type")

		acc := e.newStaff(t, s, "A-1", "Nasrin", staff.TypeAccountant)
		_, err = e.sf.CreateAccount(s.ctx, acc.ID, staff.AccountInput{Email: "karim@" + s.id.String()[:8] + ".test", Password: "Account@123"})
		assert.Equal(t, "email_taken", errCode(t, err))

		// Linking an existing user at creation; the same user can't be linked twice.
		u, err := e.auth.CreateUser(s.ctx, authmod.CreateUserInput{SchoolID: &s.id, Email: "existing@" + s.id.String()[:8] + ".test", Password: "Password@1", FullName: "Existing", Roles: []string{"teacher"}})
		require.NoError(t, err)
		_, err = e.sf.CreateStaff(s.ctx, staff.StaffInput{EmployeeCode: "T-9", FullName: "Existing", StaffType: staff.TypeTeacher, Gender: "female", UserID: &u.ID})
		require.NoError(t, err)
		_, err = e.sf.CreateStaff(s.ctx, staff.StaffInput{EmployeeCode: "T-10", FullName: "Dup", StaffType: staff.TypeTeacher, Gender: "female", UserID: &u.ID})
		assert.Equal(t, "user_already_linked", errCode(t, err))

		other := e.newSchool(t)
		_, err = e.sf.CreateStaff(other.ctx, staff.StaffInput{EmployeeCode: "T-1", FullName: "Thief", StaffType: staff.TypeTeacher, Gender: "male", UserID: &u.ID})
		assert.Contains(t, details(err), "user_id", "a user from another school can't be linked")
	})

	t.Run("subject assignments", func(t *testing.T) {
		s := e.newSchool(t)
		k := e.newStaff(t, s, "T-1", "Karim", staff.TypeTeacher)
		r := e.newStaff(t, s, "T-2", "Rina", staff.TypeTeacher)

		a, err := e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: s.c6A, SubjectID: s.math})
		require.NoError(t, err)
		assert.Equal(t, "Karim", a.StaffName)
		assert.Equal(t, "Class 6", a.ClassName)
		assert.Equal(t, "A", a.SectionName)
		assert.Equal(t, "109", a.SubjectCode)
		assert.Equal(t, s.year.ID, a.AcademicYearID, "defaults to the active year")

		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: r.ID, SectionID: s.c6A, SubjectID: s.math})
		assert.Equal(t, "subject_already_assigned", errCode(t, err))

		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: s.c6A, SubjectID: s.science})
		assert.Contains(t, details(err), "subject_id", "Science isn't taught in Class 6")

		acc := e.newStaff(t, s, "A-1", "Nasrin", staff.TypeAccountant)
		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: acc.ID, SectionID: s.c6B, SubjectID: s.math})
		assert.Contains(t, details(err), "staff_id")

		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: uuid.New(), SubjectID: s.math})
		assert.Contains(t, details(err), "section_id")

		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: s.c9A, SubjectID: s.science})
		require.NoError(t, err)

		mine, err := e.sf.ListAssignments(s.ctx, staff.AssignmentFilter{StaffID: &k.ID})
		require.NoError(t, err)
		assert.Len(t, mine, 2)

		sec, err := e.sf.ListAssignments(s.ctx, staff.AssignmentFilter{SectionID: &s.c9A})
		require.NoError(t, err)
		assert.Len(t, sec, 1)

		assert.Equal(t, "staff_has_assignments", errCode(t, e.sf.DeleteStaff(s.ctx, k.ID)))
		assert.Equal(t, "section_in_use", errCode(t, e.ac.DeleteSection(s.ctx, s.c9A)), "academics asks staff before deleting a section")

		require.NoError(t, e.sf.DeleteAssignment(s.ctx, a.ID))
		assert.Equal(t, "assignment_not_found", errCode(t, e.sf.DeleteAssignment(s.ctx, a.ID)))
	})

	t.Run("section matrix replaces all subjects at once", func(t *testing.T) {
		s := e.newSchool(t)
		k := e.newStaff(t, s, "T-1", "Karim", staff.TypeTeacher)
		r := e.newStaff(t, s, "T-2", "Rina", staff.TypeTeacher)

		got, err := e.sf.SetSectionAssignments(s.ctx, s.c9A, nil, []staff.SectionSubjectTeacher{
			{SubjectID: s.math, StaffID: &k.ID}, {SubjectID: s.science, StaffID: &r.ID}, {SubjectID: s.bangla},
		})
		require.NoError(t, err)
		assert.Len(t, got, 2, "bangla left unassigned")

		got, err = e.sf.SetSectionAssignments(s.ctx, s.c9A, nil, []staff.SectionSubjectTeacher{{SubjectID: s.math, StaffID: &r.ID}})
		require.NoError(t, err)
		require.Len(t, got, 1)
		assert.Equal(t, "Rina", got[0].StaffName)

		all, err := e.sf.ListAssignments(s.ctx, staff.AssignmentFilter{SectionID: &s.c9A})
		require.NoError(t, err)
		assert.Len(t, all, 1, "the old matrix was replaced")

		_, err = e.sf.SetSectionAssignments(s.ctx, s.c6A, nil, []staff.SectionSubjectTeacher{{SubjectID: s.science, StaffID: &k.ID}})
		assert.Contains(t, details(err), "items[0].subject_id")
		_, err = e.sf.SetSectionAssignments(s.ctx, s.c6A, nil, []staff.SectionSubjectTeacher{{SubjectID: s.math}, {SubjectID: s.math}})
		assert.Contains(t, details(err), "items[1].subject_id")

		// A bad teacher in the middle rolls back the whole replace.
		acc := e.newStaff(t, s, "A-1", "Acc", staff.TypeAccountant)
		_, err = e.sf.SetSectionAssignments(s.ctx, s.c9A, nil, []staff.SectionSubjectTeacher{{SubjectID: s.math, StaffID: &k.ID}, {SubjectID: s.science, StaffID: &acc.ID}})
		assert.Contains(t, details(err), "items[1].staff_id")
		all, _ = e.sf.ListAssignments(s.ctx, staff.AssignmentFilter{SectionID: &s.c9A})
		require.Len(t, all, 1)
		assert.Equal(t, r.ID, all[0].StaffID)
	})

	t.Run("class teachers", func(t *testing.T) {
		s := e.newSchool(t)
		k := e.newStaff(t, s, "T-1", "Karim", staff.TypeTeacher)
		r := e.newStaff(t, s, "T-2", "Rina", staff.TypeTeacher)

		ct, err := e.sf.SetClassTeacher(s.ctx, s.c6A, k.ID, nil)
		require.NoError(t, err)
		assert.Equal(t, "Karim", ct.StaffName)
		assert.Equal(t, "A", ct.SectionName)

		ct, err = e.sf.SetClassTeacher(s.ctx, s.c6A, r.ID, nil)
		require.NoError(t, err)
		assert.Equal(t, "Rina", ct.StaffName, "replaces the previous class teacher")

		list, err := e.sf.ListClassTeachers(s.ctx, nil)
		require.NoError(t, err)
		assert.Len(t, list, 1)

		prof, err := e.sf.GetStaff(s.ctx, r.ID)
		require.NoError(t, err)
		assert.Len(t, prof.ClassTeacherOf, 1)

		require.NoError(t, e.sf.RemoveClassTeacher(s.ctx, s.c6A, nil))
		assert.Equal(t, "class_teacher_not_found", errCode(t, e.sf.RemoveClassTeacher(s.ctx, s.c6A, nil)))
	})

	t.Run("teachers only see their own sections", func(t *testing.T) {
		s := e.newSchool(t)
		k := e.newStaff(t, s, "T-1", "Karim", staff.TypeTeacher)
		k, err := e.sf.CreateAccount(s.ctx, k.ID, staff.AccountInput{Email: "k@" + s.id.String()[:8] + ".test", Password: "Teacher@123"})
		require.NoError(t, err)

		_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: k.ID, SectionID: s.c9A, SubjectID: s.science})
		require.NoError(t, err)
		_, err = e.sf.SetClassTeacher(s.ctx, s.c6A, k.ID, nil)
		require.NoError(t, err)

		// One student in each of 6-A, 6-B and 9-A.
		var sixB uuid.UUID
		for i, sec := range []struct {
			class, section uuid.UUID
		}{{s.c6.ID, s.c6A}, {s.c6.ID, s.c6B}, {s.c9.ID, s.c9A}} {
			p, err := e.st.Admit(s.ctx, students.AdmissionInput{
				Student:   students.StudentInput{FullName: "Kid " + string(rune('A'+i)), Gender: "male"},
				Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: "G", Phone: "0171100000" + string(rune('1'+i))}, Relation: "father"}},
				Placement: students.Placement{ClassID: sec.class, SectionID: sec.section, Roll: 1},
			})
			require.NoError(t, err)
			if sec.section == s.c6B {
				sixB = p.ID
			}
		}

		teacher := as(s, *k.UserID, "students:read", "academics:read")
		all, ids, err := e.sf.AllowedSections(teacher)
		require.NoError(t, err)
		assert.False(t, all)
		assert.ElementsMatch(t, []uuid.UUID{s.c6A, s.c9A}, ids, "assigned subject section + class-teacher section")

		ok, err := e.sf.CanTeachSubject(teacher, s.c9A, s.science)
		require.NoError(t, err)
		assert.True(t, ok)
		ok, err = e.sf.CanTeachSubject(teacher, s.c9A, s.math)
		require.NoError(t, err)
		assert.False(t, ok, "class teacher of 6-A but not the 9-A math teacher")

		list, total, err := e.st.ListStudents(teacher, students.ListFilter{}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Len(t, list, 2)

		_, _, err = e.st.ListStudents(teacher, students.ListFilter{SectionID: &s.c6B}, httpx.Page{Page: 1, PageSize: 20})
		assert.Equal(t, "section_not_assigned", errCode(t, err))
		_, err = e.st.GetStudent(teacher, sixB)
		assert.Equal(t, "student_not_found", errCode(t, err))
		_, _, err = e.st.ListGuardians(teacher, "", httpx.Page{Page: 1, PageSize: 20})
		assert.Equal(t, httpx.CodeForbidden, errCode(t, err))

		// An admin with sections:all sees everything.
		admin := as(s, uuid.New(), "students:read", staff.PermAllSections)
		_, total, err = e.st.ListStudents(admin, students.ListFilter{}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)

		// A teacher login with no staff record sees nothing.
		stranger := as(s, uuid.New(), "students:read")
		_, total, err = e.st.ListStudents(stranger, students.ListFilter{}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.Zero(t, total)

		me, err := e.sf.MyProfile(teacher)
		require.NoError(t, err)
		assert.Equal(t, k.ID, me.ID)
		assert.Len(t, me.Assignments, 1)
		assert.Len(t, me.ClassTeacherOf, 1)
		_, err = e.sf.MyProfile(stranger)
		assert.Equal(t, "not_staff", errCode(t, err))
	})

	t.Run("tenant isolation", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		ka := e.newStaff(t, a, "T-1", "A teacher", staff.TypeTeacher)

		_, err := e.sf.GetStaff(b.ctx, ka.ID)
		assert.Equal(t, "staff_not_found", errCode(t, err))
		assert.Equal(t, "staff_not_found", errCode(t, e.sf.DeleteStaff(b.ctx, ka.ID)))
		_, err = e.sf.CreateAccount(b.ctx, ka.ID, staff.AccountInput{Email: "x@y.test", Password: "Password@1"})
		assert.Equal(t, "staff_not_found", errCode(t, err))

		// B can't assign A's teacher, nor use A's section.
		_, err = e.sf.CreateAssignment(b.ctx, staff.AssignmentInput{StaffID: ka.ID, SectionID: b.c6A, SubjectID: b.math})
		assert.Contains(t, details(err), "staff_id")
		kb := e.newStaff(t, b, "T-1", "B teacher", staff.TypeTeacher)
		_, err = e.sf.CreateAssignment(b.ctx, staff.AssignmentInput{StaffID: kb.ID, SectionID: a.c6A, SubjectID: a.math})
		assert.Contains(t, details(err), "section_id")
		_, err = e.sf.SetClassTeacher(b.ctx, a.c6A, kb.ID, nil)
		assert.Contains(t, details(err), "section_id")

		list, total, err := e.sf.ListStaff(b.ctx, staff.StaffFilter{}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 1, total)
		assert.Equal(t, "B teacher", list[0].FullName, "same employee code is fine in another school")
	})
}
