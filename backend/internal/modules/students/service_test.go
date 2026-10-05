package students_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

var page = httpx.Page{Page: 1, PageSize: 50}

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

// env wires the real academics and students services the same way main.go
// does, including the usage checker that guards section/year deletes.
type env struct {
	pool *pgxpool.Pool
	ac   academics.Service
	st   students.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	var st students.Service
	ac := academics.NewService(pool, academics.WithUsageChecker(academics.UsageFuncs{
		Section: func(ctx context.Context, id uuid.UUID) (bool, error) { return st.SectionInUse(ctx, id) },
		Year:    func(ctx context.Context, id uuid.UUID) (bool, error) { return st.AcademicYearInUse(ctx, id) },
	}))
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)
	st = students.NewService(pool, ac, store)
	return &env{pool: pool, ac: ac, st: st}
}

// school is a ready-made tenant: 2026 (active) and 2027, Classes 6 and 7
// each with sections A and B.
type school struct {
	ctx                context.Context
	y2026, y2027       academics.AcademicYear
	c6, c7             academics.Class
	c6A, c6B, c7A, c7B uuid.UUID
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	ctx := testutil.SchoolCtx(testutil.CreateSchool(t, e.pool, "st"+uuid.NewString()[:8]))
	y26, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y26.ID)
	require.NoError(t, err)
	y27, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2027", StartDate: day("2027-01-01"), EndDate: day("2027-12-31")})
	require.NoError(t, err)

	mk := func(name string, level int) (academics.Class, uuid.UUID, uuid.UUID) {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		a, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: "A"})
		require.NoError(t, err)
		b, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: "B"})
		require.NoError(t, err)
		return c, a.ID, b.ID
	}
	s := school{ctx: ctx, y2026: y26, y2027: y27}
	s.c6, s.c6A, s.c6B = mk("Class 6", 6)
	s.c7, s.c7A, s.c7B = mk("Class 7", 7)
	return s
}

func newGuardian(name, phone string) students.GuardianLink {
	return students.GuardianLink{New: &students.GuardianInput{FullName: name, Phone: phone}, Relation: "father"}
}

func admission(name string, classID, sectionID uuid.UUID, roll int, g students.GuardianLink) students.AdmissionInput {
	return students.AdmissionInput{
		Student:   students.StudentInput{FullName: name, Gender: "male"},
		Guardians: []students.GuardianLink{g},
		Placement: students.Placement{ClassID: classID, SectionID: sectionID, Roll: roll},
	}
}

func (e *env) admit(t *testing.T, s school, name string, sectionID uuid.UUID, roll int, phone string) students.Profile {
	t.Helper()
	classID := s.c6.ID
	if sectionID == s.c7A || sectionID == s.c7B {
		classID = s.c7.ID
	}
	p, err := e.st.Admit(s.ctx, admission(name, classID, sectionID, roll, newGuardian(name+" Sr", phone)))
	require.NoError(t, err)
	return p
}

func TestStudentsService(t *testing.T) {
	e := newEnv(t)

	t.Run("admission creates student, guardian and enrollment", func(t *testing.T) {
		s := e.newSchool(t)
		in := admission("Rahim Uddin", s.c6.ID, s.c6A, 1, newGuardian("Karim Uddin", "+880 1711-000001"))
		in.Student.FullNameBn = "রহিম উদ্দিন"
		in.Student.BirthRegistrationNo = "20151234567890123"
		in.Student.DateOfBirth = ptr(day("2014-03-15"))

		p, err := e.st.Admit(s.ctx, in)
		require.NoError(t, err)
		assert.Equal(t, "20260001", p.StudentCode, "auto code = start year + sequence")
		assert.Equal(t, "রহিম উদ্দিন", p.FullNameBn)
		assert.Equal(t, students.StatusActive, p.Status)

		require.Len(t, p.Guardians, 1)
		assert.True(t, p.Guardians[0].IsPrimary, "the first guardian becomes primary")
		assert.Equal(t, "01711000001", p.Guardians[0].Phone, "phone is normalized")

		require.Len(t, p.Enrollments, 1)
		en := p.Enrollments[0]
		assert.Equal(t, "Class 6", en.ClassName)
		assert.Equal(t, "A", en.SectionName)
		assert.Equal(t, "2026", en.AcademicYearName)
		assert.Equal(t, 1, en.Roll)

		p2 := e.admit(t, s, "Second", s.c6A, 2, "01711000002")
		assert.Equal(t, "20260002", p2.StudentCode)
	})

	t.Run("admission validation", func(t *testing.T) {
		s := e.newSchool(t)
		cases := map[string]struct {
			mutate func(*students.AdmissionInput)
			field  string
		}{
			"no guardians":      {func(in *students.AdmissionInput) { in.Guardians = nil }, "guardians"},
			"bad phone":         {func(in *students.AdmissionInput) { in.Guardians[0].New.Phone = "12345" }, "guardians[0].phone"},
			"bad relation":      {func(in *students.AdmissionInput) { in.Guardians[0].Relation = "boss" }, "guardians[0].relation"},
			"both id and new":   {func(in *students.AdmissionInput) { in.Guardians[0].GuardianID = ptr(uuid.New()) }, "guardians[0].guardian_id"},
			"bad gender":        {func(in *students.AdmissionInput) { in.Student.Gender = "x" }, "student.gender"},
			"short BRN":         {func(in *students.AdmissionInput) { in.Student.BirthRegistrationNo = "123" }, "student.birth_registration_no"},
			"wrong section":     {func(in *students.AdmissionInput) { in.Placement.SectionID = s.c7A }, "enrollment.section_id"},
			"unknown class":     {func(in *students.AdmissionInput) { in.Placement.ClassID = uuid.New() }, "enrollment.class_id"},
			"unknown year":      {func(in *students.AdmissionInput) { in.Placement.AcademicYearID = ptr(uuid.New()) }, "enrollment.academic_year_id"},
			"future birth date": {func(in *students.AdmissionInput) { in.Student.DateOfBirth = ptr(time.Now().AddDate(1, 0, 0)) }, "student.date_of_birth"},
		}
		for name, tc := range cases {
			t.Run(name, func(t *testing.T) {
				in := admission("X", s.c6.ID, s.c6A, 1, newGuardian("G", "01711000009"))
				tc.mutate(&in)
				_, err := e.st.Admit(s.ctx, in)
				assert.Equal(t, httpx.CodeValidation, errCode(t, err))
				assert.Contains(t, details(err), tc.field)
			})
		}
	})

	t.Run("roll clash rolls back the whole admission", func(t *testing.T) {
		s := e.newSchool(t)
		e.admit(t, s, "First", s.c6A, 5, "01711000010")

		_, err := e.st.Admit(s.ctx, admission("Clash", s.c6.ID, s.c6A, 5, newGuardian("New Guardian", "01711000011")))
		assert.Equal(t, "roll_taken", errCode(t, err))
		assert.Contains(t, details(err), "enrollment.roll")

		// Nothing from the failed admission was saved, not even the guardian.
		gs, total, err := e.st.ListGuardians(s.ctx, "01711000011", page)
		require.NoError(t, err)
		assert.Zero(t, total)
		assert.Empty(t, gs)

		// The same roll in another section is fine.
		e.admit(t, s, "Other section", s.c6B, 5, "01711000011")
	})

	t.Run("explicit admission number must be unique", func(t *testing.T) {
		s := e.newSchool(t)
		in := admission("A", s.c6.ID, s.c6A, 1, newGuardian("G1", "01711000020"))
		in.StudentCode = "ADM-1"
		_, err := e.st.Admit(s.ctx, in)
		require.NoError(t, err)

		in = admission("B", s.c6.ID, s.c6A, 2, newGuardian("G2", "01711000021"))
		in.StudentCode = "ADM-1"
		_, err = e.st.Admit(s.ctx, in)
		assert.Contains(t, details(err), "student_code")
	})

	t.Run("siblings share a guardian", func(t *testing.T) {
		s := e.newSchool(t)
		first := e.admit(t, s, "Elder", s.c7A, 1, "01811000001")
		gID := first.Guardians[0].ID

		// Creating the same phone again is refused and points at the existing guardian.
		_, err := e.st.Admit(s.ctx, admission("Younger", s.c6.ID, s.c6A, 1, newGuardian("Dup", "01811000001")))
		assert.Equal(t, "guardian_phone_taken", errCode(t, err))
		assert.Equal(t, gID.String(), details(err)["existing_guardian_id"])

		in := admission("Younger", s.c6.ID, s.c6A, 1, students.GuardianLink{GuardianID: &gID, Relation: "father"})
		_, err = e.st.Admit(s.ctx, in)
		require.NoError(t, err)

		g, children, err := e.st.GetGuardian(s.ctx, gID)
		require.NoError(t, err)
		assert.Equal(t, "01811000001", g.Phone)
		assert.Len(t, children, 2)
	})

	t.Run("list, filter and search", func(t *testing.T) {
		s := e.newSchool(t)
		e.admit(t, s, "Zahid", s.c6A, 2, "01911000001")
		e.admit(t, s, "Amina", s.c6A, 1, "01911000002")
		e.admit(t, s, "Babul", s.c6B, 1, "01911000003")
		e.admit(t, s, "Chameli", s.c7A, 1, "01911000004")

		all, total, err := e.st.ListStudents(s.ctx, students.ListFilter{}, page)
		require.NoError(t, err)
		assert.EqualValues(t, 4, total)
		assert.Len(t, all, 4)

		sec, _, err := e.st.ListStudents(s.ctx, students.ListFilter{SectionID: &s.c6A}, page)
		require.NoError(t, err)
		require.Len(t, sec, 2)
		assert.Equal(t, "Amina", sec[0].FullName, "a section is listed in roll order")
		assert.Equal(t, "Class 6", sec[0].Enrollment.ClassName)
		assert.Equal(t, "A", sec[0].Enrollment.SectionName)

		cls, total, err := e.st.ListStudents(s.ctx, students.ListFilter{ClassID: &s.c6.ID}, page)
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)
		assert.Len(t, cls, 3)

		found, _, err := e.st.ListStudents(s.ctx, students.ListFilter{Search: "cham"}, page)
		require.NoError(t, err)
		require.Len(t, found, 1)
		assert.Equal(t, "Class 7", found[0].Enrollment.ClassName)

		none, total, err := e.st.ListStudents(s.ctx, students.ListFilter{AcademicYearID: &s.y2027.ID}, page)
		require.NoError(t, err)
		assert.Zero(t, total)
		assert.Empty(t, none)
	})

	t.Run("update and delete", func(t *testing.T) {
		s := e.newSchool(t)
		p := e.admit(t, s, "Old Name", s.c6A, 7, "01511000001")

		up, err := e.st.UpdateStudent(s.ctx, p.ID, students.StudentInput{FullName: "New Name", Gender: "female", BloodGroup: "O+", Status: students.StatusTransferred})
		require.NoError(t, err)
		assert.Equal(t, "New Name", up.FullName)
		assert.Equal(t, "O+", up.BloodGroup)
		assert.Equal(t, students.StatusTransferred, up.Status)
		assert.Equal(t, p.AdmissionDate, up.AdmissionDate, "admission date is kept when not sent")

		_, err = e.st.UpdateStudent(s.ctx, p.ID, students.StudentInput{FullName: "x", Gender: "male", BloodGroup: "Z"})
		assert.Contains(t, details(err), "blood_group")

		require.NoError(t, e.st.DeleteStudent(s.ctx, p.ID))
		_, err = e.st.GetStudent(s.ctx, p.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))

		// The deleted student's roll is free again.
		e.admit(t, s, "Replacement", s.c6A, 7, "01511000002")
	})

	t.Run("guardian links and primary", func(t *testing.T) {
		s := e.newSchool(t)
		p := e.admit(t, s, "Child", s.c6A, 1, "01611000001")
		father := p.Guardians[0].ID

		mother := students.GuardianLink{New: &students.GuardianInput{FullName: "Mother", Phone: "01611000002"}, Relation: "mother", IsPrimary: true}
		gs, err := e.st.LinkGuardian(s.ctx, p.ID, mother)
		require.NoError(t, err)
		require.Len(t, gs, 2)
		assert.Equal(t, "Mother", gs[0].FullName, "primary is listed first")
		assert.True(t, gs[0].IsPrimary)
		assert.False(t, gs[1].IsPrimary, "only one primary")
		motherID := gs[0].ID

		_, err = e.st.LinkGuardian(s.ctx, p.ID, students.GuardianLink{GuardianID: &father, Relation: "father"})
		assert.Equal(t, "guardian_already_linked", errCode(t, err))

		gs, err = e.st.SetPrimaryGuardian(s.ctx, p.ID, father)
		require.NoError(t, err)
		assert.Equal(t, father, gs[0].ID)

		_, err = e.st.SetPrimaryGuardian(s.ctx, p.ID, uuid.New())
		assert.Equal(t, "guardian_not_found", errCode(t, err))
		gs, _ = e.st.UnlinkGuardian(s.ctx, p.ID, uuid.New())
		assert.Nil(t, gs)

		// Removing the primary promotes the remaining guardian.
		gs, err = e.st.UnlinkGuardian(s.ctx, p.ID, father)
		require.NoError(t, err)
		require.Len(t, gs, 1)
		assert.Equal(t, motherID, gs[0].ID)
		assert.True(t, gs[0].IsPrimary)

		_, err = e.st.UnlinkGuardian(s.ctx, p.ID, motherID)
		assert.Equal(t, "last_guardian", errCode(t, err))

		g, err := e.st.UpdateGuardian(s.ctx, motherID, students.GuardianInput{FullName: "Mother Updated", Phone: "01611000099", Occupation: "Teacher"})
		require.NoError(t, err)
		assert.Equal(t, "Teacher", g.Occupation)
		_, err = e.st.UpdateGuardian(s.ctx, motherID, students.GuardianInput{FullName: "M", Phone: "bad"})
		assert.Contains(t, details(err), "phone")
	})

	t.Run("change section and roll", func(t *testing.T) {
		s := e.newSchool(t)
		a := e.admit(t, s, "A", s.c6A, 1, "01311000001")
		e.admit(t, s, "B", s.c6B, 3, "01311000002")
		enr := a.Enrollments[0].ID

		up, err := e.st.UpdatePlacement(s.ctx, enr, s.c6B, 4)
		require.NoError(t, err)
		assert.Equal(t, "B", up.SectionName)
		assert.Equal(t, 4, up.Roll)

		_, err = e.st.UpdatePlacement(s.ctx, enr, s.c6B, 3)
		assert.Equal(t, "roll_taken", errCode(t, err))
		_, err = e.st.UpdatePlacement(s.ctx, enr, s.c7A, 1)
		assert.Contains(t, details(err), "section_id", "can't move to another class's section")
		_, err = e.st.UpdatePlacement(s.ctx, uuid.New(), s.c6A, 1)
		assert.Equal(t, "enrollment_not_found", errCode(t, err))
	})

	t.Run("promotion", func(t *testing.T) {
		s := e.newSchool(t)
		a := e.admit(t, s, "Asha", s.c6A, 1, "01411000001")
		b := e.admit(t, s, "Bilal", s.c6A, 2, "01411000002")
		c := e.admit(t, s, "Chandni", s.c6B, 1, "01411000003")
		ea, eb, ec := a.Enrollments[0].ID, b.Enrollments[0].ID, c.Enrollments[0].ID

		// Someone already holds roll 1 in Class 7-A for 2027.
		_, err := e.st.Admit(s.ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: "Transfer In", Gender: "female"},
			Guardians: []students.GuardianLink{newGuardian("TG", "01411000099")},
			Placement: students.Placement{AcademicYearID: &s.y2027.ID, ClassID: s.c7.ID, SectionID: s.c7A, Roll: 1},
		})
		require.NoError(t, err)

		base := students.PromotionInput{ToAcademicYearID: s.y2027.ID, ToSectionID: s.c7A}

		keep := base
		keep.RollMode = students.RollKeep
		keep.Items = []students.PromotionItem{{EnrollmentID: ea}, {EnrollmentID: eb}}
		_, err = e.st.Promote(s.ctx, keep)
		assert.Equal(t, "roll_taken", errCode(t, err), "Asha's roll 1 is taken in 7-A")

		seq := base
		seq.RollMode = students.RollSequential
		seq.Items = []students.PromotionItem{{EnrollmentID: eb}, {EnrollmentID: ea}}
		out, err := e.st.Promote(s.ctx, seq)
		require.NoError(t, err)
		require.Len(t, out, 2)
		assert.Equal(t, "Class 7", out[0].ClassName, "defaults to the next class")
		assert.Equal(t, 2, out[0].Roll, "sequential skips the taken roll 1")
		assert.Equal(t, 3, out[1].Roll)
		assert.Equal(t, eb, *out[0].PromotedFromID)

		old, err := e.st.GetEnrollment(s.ctx, ea)
		require.NoError(t, err)
		assert.Equal(t, students.EnrollmentPromoted, old.Status)

		// Already promoted -> not active; promoting again is refused.
		_, err = e.st.Promote(s.ctx, seq)
		assert.Equal(t, "enrollment_not_active", errCode(t, err))

		// Manual rolls: collision with an existing roll is refused.
		man := base
		man.RollMode = students.RollManual
		man.Items = []students.PromotionItem{{EnrollmentID: ec, Roll: ptr(2)}}
		_, err = e.st.Promote(s.ctx, man)
		assert.Equal(t, "roll_taken", errCode(t, err))
		man.Items[0].Roll = nil
		_, err = e.st.Promote(s.ctx, man)
		assert.Contains(t, details(err), "items[0].roll")
		man.Items[0].Roll = ptr(10)
		out, err = e.st.Promote(s.ctx, man)
		require.NoError(t, err)
		assert.Equal(t, 10, out[0].Roll)

		// The profile now shows both years, newest first.
		prof, err := e.st.GetStudent(s.ctx, a.ID)
		require.NoError(t, err)
		require.Len(t, prof.Enrollments, 2)
		assert.Equal(t, "2027", prof.Enrollments[0].AcademicYearName)
	})

	t.Run("promotion rules", func(t *testing.T) {
		s := e.newSchool(t)
		six := e.admit(t, s, "Six", s.c6A, 1, "01412000001")
		seven := e.admit(t, s, "Seven", s.c7A, 1, "01412000002")

		in := students.PromotionInput{ToAcademicYearID: s.y2026.ID, ToSectionID: s.c7A, RollMode: students.RollKeep,
			Items: []students.PromotionItem{{EnrollmentID: six.Enrollments[0].ID}}}
		_, err := e.st.Promote(s.ctx, in)
		assert.Contains(t, details(err), "to_academic_year_id", "same year")

		in.ToAcademicYearID = s.y2027.ID
		in.Items = append(in.Items, students.PromotionItem{EnrollmentID: seven.Enrollments[0].ID})
		_, err = e.st.Promote(s.ctx, in)
		assert.Contains(t, details(err), "items", "mixed classes")

		// Class 7 is the last class: no automatic next class.
		in.Items = []students.PromotionItem{{EnrollmentID: seven.Enrollments[0].ID}}
		_, err = e.st.Promote(s.ctx, in)
		assert.Contains(t, details(err), "to_class_id")

		// Repeating a year: explicit same class in the new year is allowed.
		in.ToClassID = &s.c7.ID
		_, err = e.st.Promote(s.ctx, in)
		require.NoError(t, err)

		// Wrong section for the target class.
		in2 := students.PromotionInput{ToAcademicYearID: s.y2027.ID, ToSectionID: s.c6A, RollMode: students.RollKeep,
			Items: []students.PromotionItem{{EnrollmentID: six.Enrollments[0].ID}}}
		_, err = e.st.Promote(s.ctx, in2)
		assert.Contains(t, details(err), "to_section_id")

		_, err = e.st.Promote(s.ctx, students.PromotionInput{ToAcademicYearID: s.y2027.ID, ToSectionID: s.c7A, RollMode: "random",
			Items: []students.PromotionItem{{EnrollmentID: six.Enrollments[0].ID}}})
		assert.Contains(t, details(err), "roll_mode")
	})

	t.Run("academics can't delete sections or years in use", func(t *testing.T) {
		s := e.newSchool(t)
		e.admit(t, s, "Kid", s.c6A, 1, "01711999001")
		assert.Equal(t, "section_in_use", errCode(t, e.ac.DeleteSection(s.ctx, s.c6A)))
		require.NoError(t, e.ac.DeleteSection(s.ctx, s.c6B), "an empty section can still be deleted")

		_, err := e.ac.ActivateAcademicYear(s.ctx, s.y2027.ID)
		require.NoError(t, err)
		assert.Equal(t, "academic_year_in_use", errCode(t, e.ac.DeleteAcademicYear(s.ctx, s.y2026.ID)))
	})

	t.Run("tenant isolation", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		pa := e.admit(t, a, "A kid", a.c6A, 1, "01722000001")
		gA := pa.Guardians[0].ID
		eA := pa.Enrollments[0].ID

		_, err := e.st.GetStudent(b.ctx, pa.ID)
		assert.Equal(t, "student_not_found", errCode(t, err))
		_, _, err = e.st.GetGuardian(b.ctx, gA)
		assert.Equal(t, "guardian_not_found", errCode(t, err))
		_, err = e.st.GetEnrollment(b.ctx, eA)
		assert.Equal(t, "enrollment_not_found", errCode(t, err))
		_, err = e.st.UpdateStudent(b.ctx, pa.ID, students.StudentInput{FullName: "hacked", Gender: "male"})
		assert.Equal(t, "student_not_found", errCode(t, err))
		assert.Equal(t, "student_not_found", errCode(t, e.st.DeleteStudent(b.ctx, pa.ID)))
		_, err = e.st.UpdatePlacement(b.ctx, eA, b.c6A, 9)
		assert.Equal(t, "enrollment_not_found", errCode(t, err))

		// Cross-school references are rejected.
		_, err = e.st.Admit(b.ctx, admission("B kid", b.c6.ID, b.c6A, 1, students.GuardianLink{GuardianID: &gA, Relation: "father"}))
		assert.Contains(t, details(err), "guardians[0].guardian_id")
		_, err = e.st.Admit(b.ctx, admission("B kid", a.c6.ID, a.c6A, 1, newGuardian("BG", "01722000002")))
		assert.Contains(t, details(err), "enrollment.class_id")
		_, err = e.st.Promote(b.ctx, students.PromotionInput{ToAcademicYearID: b.y2027.ID, ToSectionID: b.c7A, RollMode: students.RollKeep,
			Items: []students.PromotionItem{{EnrollmentID: eA}}})
		assert.Contains(t, details(err), "items[0].enrollment_id")

		// The same guardian phone may exist in another school.
		e.admit(t, b, "B kid", b.c6A, 1, "01722000001")

		list, total, err := e.st.ListStudents(b.ctx, students.ListFilter{}, page)
		require.NoError(t, err)
		assert.EqualValues(t, 1, total)
		assert.Equal(t, "B kid", list[0].FullName)
	})

	t.Run("phone helpers", func(t *testing.T) {
		for _, ok := range []string{"01711000000", "+8801711000000", "8801911-000000", "019 1100 0000"} {
			assert.True(t, students.IsBDPhone(ok), ok)
		}
		for _, bad := range []string{"", "0171100000", "01211000000", "+1 555 0100", "0171100000a"} {
			assert.False(t, students.IsBDPhone(bad), bad)
		}
	})
}
