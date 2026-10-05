package academics_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

var page1 = httpx.Page{Page: 1, PageSize: 20}

func date(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func code(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func status(t *testing.T, err error) int {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Status
}

func bangla() academics.SubjectInput {
	return academics.SubjectInput{
		Code: "101", Name: "Bangla 1st Paper", NameBn: "বাংলা ১ম পত্র",
		CQ: academics.MarkPart{FullMarks: 70, PassMarks: 23}, MCQ: academics.MarkPart{FullMarks: 30, PassMarks: 10},
	}
}

func TestAcademicsService(t *testing.T) {
	pool, _ := testutil.Postgres(t)
	svc := academics.NewService(pool)

	// newSchool gives each subtest its own tenant so subtests never interfere.
	newSchool := func(t *testing.T) context.Context {
		t.Helper()
		return testutil.SchoolCtx(testutil.CreateSchool(t, pool, "s"+uuid.NewString()[:8]))
	}

	t.Run("academic years: create, list, update", func(t *testing.T) {
		ctx := newSchool(t)
		y, err := svc.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: " 2026 ", StartDate: date("2026-01-01"), EndDate: date("2026-12-31")})
		require.NoError(t, err)
		assert.Equal(t, "2026", y.Name, "name is trimmed")
		assert.False(t, y.IsActive)

		_, err = svc.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2025", StartDate: date("2025-01-01"), EndDate: date("2025-12-31")})
		require.NoError(t, err)

		list, total, err := svc.ListAcademicYears(ctx, page1)
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Equal(t, "2026", list[0].Name, "newest first")

		up, err := svc.UpdateAcademicYear(ctx, y.ID, academics.AcademicYearInput{Name: "2026-27", StartDate: date("2026-01-01"), EndDate: date("2027-06-30")})
		require.NoError(t, err)
		assert.Equal(t, "2026-27", up.Name)
		assert.Equal(t, date("2027-06-30"), up.EndDate)
	})

	t.Run("academic years: validation and duplicates", func(t *testing.T) {
		ctx := newSchool(t)
		_, err := svc.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "bad", StartDate: date("2026-12-31"), EndDate: date("2026-01-01")})
		assert.Equal(t, httpx.CodeValidation, code(t, err))
		assert.Contains(t, httpx.AsAppError(err).Details, "end_date")

		in := academics.AcademicYearInput{Name: "2026", StartDate: date("2026-01-01"), EndDate: date("2026-12-31")}
		_, err = svc.CreateAcademicYear(ctx, in)
		require.NoError(t, err)
		_, err = svc.CreateAcademicYear(ctx, in)
		assert.Equal(t, 409, status(t, err))
		assert.Contains(t, httpx.AsAppError(err).Details, "name")
	})

	t.Run("academic years: exactly one active", func(t *testing.T) {
		ctx := newSchool(t)
		_, err := svc.GetActiveAcademicYear(ctx)
		assert.Equal(t, "no_active_academic_year", code(t, err))

		a, _ := svc.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2025", StartDate: date("2025-01-01"), EndDate: date("2025-12-31")})
		b, _ := svc.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: date("2026-01-01"), EndDate: date("2026-12-31")})

		_, err = svc.ActivateAcademicYear(ctx, a.ID)
		require.NoError(t, err)
		active, err := svc.ActivateAcademicYear(ctx, b.ID)
		require.NoError(t, err)
		assert.True(t, active.IsActive)

		got, err := svc.GetActiveAcademicYear(ctx)
		require.NoError(t, err)
		assert.Equal(t, b.ID, got.ID)

		old, err := svc.GetAcademicYear(ctx, a.ID)
		require.NoError(t, err)
		assert.False(t, old.IsActive, "activating b deactivates a")

		// Re-activating the already-active year is fine.
		_, err = svc.ActivateAcademicYear(ctx, b.ID)
		require.NoError(t, err)

		// The active year can't be deleted; the inactive one can.
		assert.Equal(t, "academic_year_active", code(t, svc.DeleteAcademicYear(ctx, b.ID)))
		require.NoError(t, svc.DeleteAcademicYear(ctx, a.ID))
		_, err = svc.GetAcademicYear(ctx, a.ID)
		assert.Equal(t, "academic_year_not_found", code(t, err))
	})

	t.Run("classes and sections", func(t *testing.T) {
		ctx := newSchool(t)
		c7, err := svc.CreateClass(ctx, academics.ClassInput{Name: "Class 7", NumericLevel: 7})
		require.NoError(t, err)
		c6, err := svc.CreateClass(ctx, academics.ClassInput{Name: "Class 6", NumericLevel: 6})
		require.NoError(t, err)

		capA := 40
		a, err := svc.CreateSection(ctx, c6.ID, academics.SectionInput{Name: "A", Capacity: &capA})
		require.NoError(t, err)
		_, err = svc.CreateSection(ctx, c6.ID, academics.SectionInput{Name: "B"})
		require.NoError(t, err)
		// Same section name in another class is fine.
		_, err = svc.CreateSection(ctx, c7.ID, academics.SectionInput{Name: "A"})
		require.NoError(t, err)

		list, total, err := svc.ListClasses(ctx, page1)
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Equal(t, "Class 6", list[0].Name, "ordered by level")
		assert.Len(t, list[0].Sections, 2)
		assert.Len(t, list[1].Sections, 1)
		require.NotNil(t, list[0].Sections[0].Capacity)
		assert.Equal(t, 40, *list[0].Sections[0].Capacity)

		// Duplicates
		_, err = svc.CreateClass(ctx, academics.ClassInput{Name: "Class 6", NumericLevel: 8})
		assert.Contains(t, httpx.AsAppError(err).Details, "name")
		_, err = svc.CreateClass(ctx, academics.ClassInput{Name: "Six", NumericLevel: 6})
		assert.Contains(t, httpx.AsAppError(err).Details, "numeric_level")
		_, err = svc.CreateSection(ctx, c6.ID, academics.SectionInput{Name: "A"})
		assert.Equal(t, 409, status(t, err))

		// Update section: capacity can be cleared.
		up, err := svc.UpdateSection(ctx, a.ID, academics.SectionInput{Name: "Padma"})
		require.NoError(t, err)
		assert.Equal(t, "Padma", up.Name)
		assert.Nil(t, up.Capacity)

		// A class with sections can't be deleted until its sections are gone.
		assert.Equal(t, "class_has_sections", code(t, svc.DeleteClass(ctx, c7.ID)))
		secs, err := svc.ListSections(ctx, c7.ID)
		require.NoError(t, err)
		require.NoError(t, svc.DeleteSection(ctx, secs[0].ID))
		require.NoError(t, svc.DeleteClass(ctx, c7.ID))
		_, err = svc.GetClass(ctx, c7.ID)
		assert.Equal(t, "class_not_found", code(t, err))

		// Deleted names can be reused.
		_, err = svc.CreateClass(ctx, academics.ClassInput{Name: "Class 7", NumericLevel: 7})
		require.NoError(t, err)

		// Missing section/class
		_, err = svc.CreateSection(ctx, uuid.New(), academics.SectionInput{Name: "X"})
		assert.Equal(t, "class_not_found", code(t, err))
		_, err = svc.UpdateClass(ctx, uuid.New(), academics.ClassInput{Name: "x", NumericLevel: 1})
		assert.Equal(t, "class_not_found", code(t, err))
	})

	t.Run("subjects: marks validation", func(t *testing.T) {
		ctx := newSchool(t)
		s, err := svc.CreateSubject(ctx, bangla())
		require.NoError(t, err)
		assert.Equal(t, 100, s.TotalFullMarks())
		assert.Equal(t, "বাংলা ১ম পত্র", s.NameBn)

		bad := bangla()
		bad.Code = "999"
		bad.CQ.PassMarks = 80 // more than full marks
		_, err = svc.CreateSubject(ctx, bad)
		assert.Contains(t, httpx.AsAppError(err).Details, "cq_pass_marks")

		empty := academics.SubjectInput{Code: "000", Name: "Nothing"}
		_, err = svc.CreateSubject(ctx, empty)
		assert.Equal(t, httpx.CodeValidation, code(t, err))

		_, err = svc.CreateSubject(ctx, bangla())
		assert.Contains(t, httpx.AsAppError(err).Details, "code")

		upIn := bangla()
		upIn.Practical = academics.MarkPart{FullMarks: 25, PassMarks: 8}
		up, err := svc.UpdateSubject(ctx, s.ID, upIn)
		require.NoError(t, err)
		assert.Equal(t, 125, up.TotalFullMarks())
	})

	t.Run("subjects: search and paging", func(t *testing.T) {
		ctx := newSchool(t)
		for _, in := range []academics.SubjectInput{
			{Code: "101", Name: "Bangla 1st Paper", NameBn: "বাংলা", CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}},
			{Code: "107", Name: "English 1st Paper", CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}},
			{Code: "109", Name: "Mathematics", CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}},
		} {
			_, err := svc.CreateSubject(ctx, in)
			require.NoError(t, err)
		}
		got, total, err := svc.ListSubjects(ctx, "paper", page1)
		require.NoError(t, err)
		assert.EqualValues(t, 2, total)
		assert.Len(t, got, 2)

		got, _, err = svc.ListSubjects(ctx, "বাংলা", page1)
		require.NoError(t, err)
		require.Len(t, got, 1)
		assert.Equal(t, "101", got[0].Code)

		got, total, err = svc.ListSubjects(ctx, "", httpx.Page{Page: 2, PageSize: 2})
		require.NoError(t, err)
		assert.EqualValues(t, 3, total)
		require.Len(t, got, 1)
		assert.Equal(t, "109", got[0].Code)
	})

	t.Run("class subjects: replace whole set", func(t *testing.T) {
		ctx := newSchool(t)
		c9, _ := svc.CreateClass(ctx, academics.ClassInput{Name: "Class 9", NumericLevel: 9})
		b, _ := svc.CreateSubject(ctx, bangla())
		hm, _ := svc.CreateSubject(ctx, academics.SubjectInput{
			Code: "126", Name: "Higher Mathematics",
			CQ: academics.MarkPart{FullMarks: 50, PassMarks: 17}, MCQ: academics.MarkPart{FullMarks: 25, PassMarks: 8},
			Practical: academics.MarkPart{FullMarks: 25, PassMarks: 8},
		})

		got, err := svc.SetClassSubjects(ctx, c9.ID, []academics.ClassSubjectInput{
			{SubjectID: hm.ID, IsOptional: true},
			{SubjectID: b.ID},
		})
		require.NoError(t, err)
		require.Len(t, got, 2)
		assert.Equal(t, "126", got[0].Subject.Code, "input order is the display order")
		assert.True(t, got[0].IsOptional)
		assert.Equal(t, 25, got[0].Subject.Practical.FullMarks)

		// Replace with a smaller set.
		got, err = svc.SetClassSubjects(ctx, c9.ID, []academics.ClassSubjectInput{{SubjectID: b.ID}})
		require.NoError(t, err)
		require.Len(t, got, 1)

		listed, err := svc.ListClassSubjects(ctx, c9.ID)
		require.NoError(t, err)
		assert.Len(t, listed, 1)

		// A subject used by a class can't be deleted; an unused one can.
		assert.Equal(t, "subject_in_use", code(t, svc.DeleteSubject(ctx, b.ID)))
		require.NoError(t, svc.DeleteSubject(ctx, hm.ID))

		// Duplicates and unknown subjects are rejected, and nothing changes.
		_, err = svc.SetClassSubjects(ctx, c9.ID, []academics.ClassSubjectInput{{SubjectID: b.ID}, {SubjectID: b.ID}})
		assert.Equal(t, httpx.CodeValidation, code(t, err))
		_, err = svc.SetClassSubjects(ctx, c9.ID, []academics.ClassSubjectInput{{SubjectID: b.ID}, {SubjectID: uuid.New()}})
		assert.Equal(t, httpx.CodeValidation, code(t, err))
		listed, _ = svc.ListClassSubjects(ctx, c9.ID)
		assert.Len(t, listed, 1, "failed replace rolled back")

		// Empty list clears everything.
		got, err = svc.SetClassSubjects(ctx, c9.ID, nil)
		require.NoError(t, err)
		assert.Empty(t, got)
	})

	t.Run("tenant isolation", func(t *testing.T) {
		ctxA, ctxB := newSchool(t), newSchool(t)

		yearA, _ := svc.CreateAcademicYear(ctxA, academics.AcademicYearInput{Name: "2026", StartDate: date("2026-01-01"), EndDate: date("2026-12-31")})
		classA, _ := svc.CreateClass(ctxA, academics.ClassInput{Name: "Class 6", NumericLevel: 6})
		secA, _ := svc.CreateSection(ctxA, classA.ID, academics.SectionInput{Name: "A"})
		subjA, _ := svc.CreateSubject(ctxA, bangla())

		// School B can reuse the same names/codes: uniqueness is per school.
		classB, err := svc.CreateClass(ctxB, academics.ClassInput{Name: "Class 6", NumericLevel: 6})
		require.NoError(t, err)
		_, err = svc.CreateSubject(ctxB, bangla())
		require.NoError(t, err)

		// School B sees none of A's rows...
		_, err = svc.GetAcademicYear(ctxB, yearA.ID)
		assert.Equal(t, 404, status(t, err))
		_, err = svc.GetClass(ctxB, classA.ID)
		assert.Equal(t, 404, status(t, err))
		_, err = svc.GetSection(ctxB, secA.ID)
		assert.Equal(t, 404, status(t, err))
		_, err = svc.GetSubject(ctxB, subjA.ID)
		assert.Equal(t, 404, status(t, err))
		years, total, err := svc.ListAcademicYears(ctxB, page1)
		require.NoError(t, err)
		assert.Zero(t, total)
		assert.Empty(t, years)

		// ...and cannot change or delete them.
		_, err = svc.UpdateClass(ctxB, classA.ID, academics.ClassInput{Name: "hacked", NumericLevel: 1})
		assert.Equal(t, 404, status(t, err))
		_, err = svc.ActivateAcademicYear(ctxB, yearA.ID)
		assert.Equal(t, 404, status(t, err))
		assert.Equal(t, 404, status(t, svc.DeleteSubject(ctxB, subjA.ID)))
		assert.Equal(t, 404, status(t, svc.DeleteSection(ctxB, secA.ID)))
		_, err = svc.UpdateSection(ctxB, secA.ID, academics.SectionInput{Name: "x"})
		assert.Equal(t, 404, status(t, err))

		// Cross-school references are rejected.
		_, err = svc.CreateSection(ctxB, classA.ID, academics.SectionInput{Name: "Z"})
		assert.Equal(t, "class_not_found", code(t, err))
		_, err = svc.SetClassSubjects(ctxB, classB.ID, []academics.ClassSubjectInput{{SubjectID: subjA.ID}})
		assert.Equal(t, httpx.CodeValidation, code(t, err))

		// A's data is untouched.
		c, err := svc.GetClass(ctxA, classA.ID)
		require.NoError(t, err)
		assert.Equal(t, "Class 6", c.Name)
	})

	t.Run("no tenant in context", func(t *testing.T) {
		_, _, err := svc.ListClasses(context.Background(), page1)
		assert.Equal(t, "tenant_required", code(t, err))
	})
}
