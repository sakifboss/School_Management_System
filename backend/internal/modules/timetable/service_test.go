package timetable_test

import (
	"context"
	"io"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

func day(s string) time.Time {
	d, _ := time.Parse(time.DateOnly, s)
	return d
}

// fakePDF records the HTML it was asked to render.
type fakePDF struct{ html string }

func (f *fakePDF) RenderPDF(_ context.Context, html string) ([]byte, error) {
	f.html = html
	return []byte("%PDF-1.4"), nil
}

type env struct {
	pool *pgxpool.Pool
	ac   academics.Service
	sf   staff.Service
	tt   timetable.Service
	pdf  *fakePDF
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	e := &env{pool: pool, ac: academics.NewService(pool), pdf: &fakePDF{}}
	e.sf = staff.NewService(pool, e.ac, nil) // no logins needed here
	e.tt = timetable.NewService(timetable.Deps{
		Pool: pool, Academics: e.ac, Staff: e.sf, PDF: e.pdf,
		Schools: func(context.Context) (timetable.SchoolInfo, error) {
			return timetable.SchoolInfo{Name: "Dhaka Model School"}, nil
		},
	})
	return e
}

// school: Class 6 (A, B) with Mathematics and Bangla, Class 9 (A) with
// Science; teachers Karim and Shirin, a librarian; periods 1-2, a tiffin
// break, period 3; rooms 101 and Lab.
type school struct {
	ctx                  context.Context
	year                 academics.AcademicYear
	c6A, c6B, c9A        uuid.UUID
	math, bangla, sci    uuid.UUID
	karim, shirin, libby uuid.UUID
	p1, p2, tiffin, p3   timetable.Period
	r101, lab            timetable.Room
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "tt"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	y, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)
	s := school{ctx: ctx, year: y}

	sub := func(code, name string) uuid.UUID {
		x, err := e.ac.CreateSubject(ctx, academics.SubjectInput{Code: code, Name: name, CQ: academics.MarkPart{FullMarks: 100, PassMarks: 33}})
		require.NoError(t, err)
		return x.ID
	}
	s.math, s.bangla, s.sci = sub("109", "Mathematics"), sub("101", "Bangla"), sub("127", "Science")
	mk := func(name string, level int, subs []uuid.UUID, sections ...string) []uuid.UUID {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, n := range sections {
			sec, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: n})
			require.NoError(t, err)
			ids = append(ids, sec.ID)
		}
		var list []academics.ClassSubjectInput
		for _, x := range subs {
			list = append(list, academics.ClassSubjectInput{SubjectID: x})
		}
		_, err = e.ac.SetClassSubjects(ctx, c.ID, list)
		require.NoError(t, err)
		return ids
	}
	six := mk("Class 6", 6, []uuid.UUID{s.math, s.bangla}, "A", "B")
	s.c6A, s.c6B = six[0], six[1]
	s.c9A = mk("Class 9", 9, []uuid.UUID{s.sci, s.math}, "A")[0]

	person := func(code, name, typ string) uuid.UUID {
		st, err := e.sf.CreateStaff(ctx, staff.StaffInput{EmployeeCode: code, FullName: name, StaffType: typ, Gender: "male"})
		require.NoError(t, err)
		return st.ID
	}
	s.karim, s.shirin, s.libby = person("T-1", "Karim Hossain", staff.TypeTeacher), person("T-2", "Shirin Akter", staff.TypeTeacher), person("L-1", "Libby", staff.TypeLibrarian)

	period := func(name string, from, to int, brk bool) timetable.Period {
		p, err := e.tt.CreatePeriod(ctx, timetable.PeriodInput{Name: name, StartMinute: from, EndMinute: to, IsBreak: brk})
		require.NoError(t, err)
		return p
	}
	s.p1, s.p2 = period("1st period", 8*60, 8*60+45, false), period("2nd period", 8*60+45, 9*60+30, false)
	s.tiffin, s.p3 = period("Tiffin", 9*60+30, 10*60, true), period("3rd period", 10*60, 10*60+45, false)
	room := func(name string) timetable.Room {
		r, err := e.tt.CreateRoom(ctx, timetable.RoomInput{Name: name})
		require.NoError(t, err)
		return r
	}
	s.r101, s.lab = room("Room 101"), room("Lab")
	return s
}

func entry(day string, p timetable.Period, section, subject, teacher uuid.UUID, room *timetable.Room) timetable.EntryInput {
	in := timetable.EntryInput{Day: day, PeriodID: p.ID, SectionID: section, SubjectID: subject, StaffID: teacher}
	if room != nil {
		in.RoomID = &room.ID
	}
	return in
}

func TestTimetable(t *testing.T) {
	e := newEnv(t)

	t.Run("periods and rooms", func(t *testing.T) {
		s := e.newSchool(t)
		list, err := e.tt.ListPeriods(s.ctx)
		require.NoError(t, err)
		require.Len(t, list, 4)
		assert.Equal(t, "Tiffin", list[2].Name, "ordered by time")

		_, err = e.tt.CreatePeriod(s.ctx, timetable.PeriodInput{Name: "1ST PERIOD", StartMinute: 600, EndMinute: 640})
		assert.Equal(t, "duplicate", errCode(t, err), "names are unique, ignoring case")
		_, err = e.tt.CreatePeriod(s.ctx, timetable.PeriodInput{Name: "", StartMinute: 600, EndMinute: 590})
		assert.Equal(t, httpx.CodeValidation, errCode(t, err))
		assert.Contains(t, details(err), "name")
		assert.Contains(t, details(err), "end_time")

		_, err = e.tt.CreateRoom(s.ctx, timetable.RoomInput{Name: "lab"})
		assert.Equal(t, "duplicate", errCode(t, err))
		bad := 0
		_, err = e.tt.CreateRoom(s.ctx, timetable.RoomInput{Name: "Hall", Capacity: &bad})
		assert.Contains(t, details(err), "capacity")
	})

	t.Run("a class is placed, and every kind of clash is refused with a clear message", func(t *testing.T) {
		s := e.newSchool(t)
		first, err := e.tt.CreateEntry(s.ctx, entry("sun", s.p2, s.c6B, s.math, s.karim, &s.r101))
		require.NoError(t, err)
		assert.Equal(t, s.year.ID, first.AcademicYearID, "the active year by default")
		assert.Equal(t, "Class 6", first.ClassName)
		assert.Equal(t, "B", first.SectionName)
		assert.Equal(t, "Mathematics", first.SubjectName)
		assert.Equal(t, "Karim Hossain", first.StaffName)
		assert.Equal(t, "Room 101", first.RoomName)

		// Karim can't be in 6A at the same time.
		_, err = e.tt.CreateEntry(s.ctx, entry("sun", s.p2, s.c6A, s.bangla, s.karim, nil))
		assert.Equal(t, "timetable_clash", errCode(t, err))
		app := httpx.AsAppError(err)
		assert.Equal(t, "Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period", app.Message)
		conflicts := app.Details["conflicts"].([]map[string]any)
		require.Len(t, conflicts, 1)
		assert.Equal(t, "teacher", conflicts[0]["kind"])

		// Room 101 is taken.
		_, err = e.tt.CreateEntry(s.ctx, entry("sun", s.p2, s.c9A, s.sci, s.shirin, &s.r101))
		assert.Equal(t, "Room 101 is already used by Class 6 · B (Mathematics) on Sunday, 2nd period", httpx.AsAppError(err).Message)

		// 6B already has a class then; with Karim too it's two conflicts in one.
		_, err = e.tt.CreateEntry(s.ctx, entry("sun", s.p2, s.c6B, s.bangla, s.karim, &s.lab))
		app = httpx.AsAppError(err)
		require.Len(t, app.Details["conflicts"], 2)
		assert.Contains(t, app.Message, "Class 6 · B already has Mathematics with Karim Hossain on Sunday, 2nd period")

		// Another day, period or room is fine.
		_, err = e.tt.CreateEntry(s.ctx, entry("sun", s.p1, s.c6A, s.bangla, s.karim, &s.r101))
		require.NoError(t, err)
		_, err = e.tt.CreateEntry(s.ctx, entry("mon", s.p2, s.c6A, s.bangla, s.karim, &s.r101))
		require.NoError(t, err)
	})

	t.Run("moving a class checks the new slot and ignores itself", func(t *testing.T) {
		s := e.newSchool(t)
		a, err := e.tt.CreateEntry(s.ctx, entry("sat", s.p1, s.c6A, s.math, s.karim, &s.r101))
		require.NoError(t, err)
		_, err = e.tt.CreateEntry(s.ctx, entry("sat", s.p2, s.c6B, s.math, s.karim, nil))
		require.NoError(t, err)

		// Same slot, new room: not a clash with itself.
		moved, err := e.tt.UpdateEntry(s.ctx, a.ID, entry("sat", s.p1, s.c6A, s.math, s.karim, &s.lab))
		require.NoError(t, err)
		assert.Equal(t, "Lab", moved.RoomName)

		// Into Karim's 6B period: refused.
		_, err = e.tt.UpdateEntry(s.ctx, a.ID, entry("sat", s.p2, s.c6A, s.math, s.karim, &s.lab))
		assert.Equal(t, "timetable_clash", errCode(t, err))

		moved, err = e.tt.UpdateEntry(s.ctx, a.ID, entry("tue", s.p3, s.c6A, s.math, s.karim, &s.lab))
		require.NoError(t, err)
		assert.Equal(t, "tue", moved.Day)
		assert.Equal(t, "3rd period", moved.PeriodName)

		_, err = e.tt.UpdateEntry(s.ctx, uuid.New(), entry("tue", s.p3, s.c6A, s.math, s.karim, nil))
		assert.Equal(t, "timetable_entry_not_found", errCode(t, err))
	})

	t.Run("bad input is refused field by field", func(t *testing.T) {
		s := e.newSchool(t)
		bogus := timetable.Room{ID: uuid.New()}
		_, err := e.tt.CreateEntry(s.ctx, entry("fun", s.tiffin, s.c6A, s.sci, s.libby, &bogus))
		assert.Equal(t, httpx.CodeValidation, errCode(t, err))
		d := details(err)
		assert.Contains(t, d["day"], "must be one of")
		assert.Equal(t, "is a break; classes can't be put in it", d["period_id"])
		assert.Equal(t, "is not a subject of this class", d["subject_id"])
		assert.Equal(t, "must be an active teacher", d["staff_id"])
		assert.Equal(t, "room not found", d["room_id"])

		_, err = e.tt.CreateEntry(s.ctx, timetable.EntryInput{Day: "sun", PeriodID: uuid.New(), SectionID: uuid.New(), SubjectID: s.math, StaffID: uuid.New()})
		d = details(err)
		assert.Equal(t, "period not found", d["period_id"])
		assert.Equal(t, "section not found", d["section_id"])
		assert.Equal(t, "staff member not found", d["staff_id"])
	})

	t.Run("routines by section, teacher and room, and the PDF", func(t *testing.T) {
		s := e.newSchool(t)
		for _, in := range []timetable.EntryInput{
			entry("mon", s.p2, s.c6A, s.bangla, s.shirin, &s.r101),
			entry("sat", s.p1, s.c6A, s.math, s.karim, &s.r101),
			entry("sat", s.p2, s.c9A, s.sci, s.karim, &s.lab),
		} {
			_, err := e.tt.CreateEntry(s.ctx, in)
			require.NoError(t, err)
		}

		v, err := e.tt.View(s.ctx, timetable.ViewFilter{SectionID: &s.c6A})
		require.NoError(t, err)
		assert.Equal(t, "section", v.Kind)
		assert.Equal(t, "Class 6 · A", v.Name)
		assert.Equal(t, []string{"sat", "sun", "mon", "tue", "wed", "thu"}, v.Days)
		require.Len(t, v.Entries, 2)
		assert.Equal(t, "sat", v.Entries[0].Day, "Saturday first")
		assert.Len(t, v.Periods, 4)

		v, err = e.tt.View(s.ctx, timetable.ViewFilter{StaffID: &s.karim})
		require.NoError(t, err)
		assert.Equal(t, "Karim Hossain", v.Name)
		assert.Len(t, v.Entries, 2)

		v, err = e.tt.View(s.ctx, timetable.ViewFilter{RoomID: &s.lab.ID})
		require.NoError(t, err)
		require.Len(t, v.Entries, 1)
		assert.Equal(t, "Science", v.Entries[0].SubjectName)

		_, err = e.tt.View(s.ctx, timetable.ViewFilter{SectionID: &s.c6A, StaffID: &s.karim})
		assert.Equal(t, httpx.CodeValidation, errCode(t, err), "exactly one of section, teacher, room")

		name, file, err := e.tt.PDF(s.ctx, timetable.ViewFilter{StaffID: &s.karim})
		require.NoError(t, err)
		assert.Equal(t, "routine-karim-hossain.pdf", name)
		b, _ := io.ReadAll(file)
		assert.Equal(t, "%PDF-1.4", string(b))
		assert.Contains(t, e.pdf.html, "Class Routine: Karim Hossain")
		assert.Contains(t, e.pdf.html, "Dhaka Model School")
		assert.Contains(t, e.pdf.html, "Class 9 · A")
		assert.Equal(t, 1, strings.Count(e.pdf.html, ">Saturday<"))
	})

	t.Run("in-use periods and rooms can't be deleted; entries can", func(t *testing.T) {
		s := e.newSchool(t)
		en, err := e.tt.CreateEntry(s.ctx, entry("wed", s.p3, s.c6A, s.math, s.karim, &s.lab))
		require.NoError(t, err)
		assert.Equal(t, "period_in_use", errCode(t, e.tt.DeletePeriod(s.ctx, s.p3.ID)))
		_, err = e.tt.UpdatePeriod(s.ctx, s.p3.ID, timetable.PeriodInput{Name: "3rd period", StartMinute: 600, EndMinute: 645, IsBreak: true})
		assert.Equal(t, "period_in_use", errCode(t, err), "a period with classes can't become a break")
		assert.Equal(t, "room_in_use", errCode(t, e.tt.DeleteRoom(s.ctx, s.lab.ID)))

		require.NoError(t, e.tt.DeleteEntry(s.ctx, en.ID))
		assert.Equal(t, "timetable_entry_not_found", errCode(t, e.tt.DeleteEntry(s.ctx, en.ID)))
		require.NoError(t, e.tt.DeletePeriod(s.ctx, s.p3.ID))
		require.NoError(t, e.tt.DeleteRoom(s.ctx, s.lab.ID))
		assert.Equal(t, "period_not_found", errCode(t, e.tt.DeletePeriod(s.ctx, s.p3.ID)))
	})

	t.Run("two people saving the same slot at once: one wins, the other gets the clash", func(t *testing.T) {
		s := e.newSchool(t)
		const n = 6
		errs := make([]error, n)
		var wg sync.WaitGroup
		for i := range n {
			wg.Add(1)
			// Same teacher and slot, different sections: only one can stand.
			go func(i int) {
				defer wg.Done()
				sec := []uuid.UUID{s.c6A, s.c6B}[i%2]
				_, errs[i] = e.tt.CreateEntry(s.ctx, entry("thu", s.p1, sec, s.math, s.karim, nil))
			}(i)
		}
		wg.Wait()
		ok := 0
		for _, err := range errs {
			if err == nil {
				ok++
			} else {
				assert.Equal(t, "timetable_clash", errCode(t, err))
			}
		}
		assert.Equal(t, 1, ok)
		v, err := e.tt.View(s.ctx, timetable.ViewFilter{StaffID: &s.karim})
		require.NoError(t, err)
		assert.Len(t, v.Entries, 1)
	})

	t.Run("schools don't see each other's routines", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		_, err := e.tt.CreateEntry(a.ctx, entry("sat", a.p1, a.c6A, a.math, a.karim, nil))
		require.NoError(t, err)
		// School B can't use school A's section, period or teacher.
		_, err = e.tt.CreateEntry(b.ctx, entry("sat", a.p1, a.c6A, a.math, a.karim, nil))
		d := details(err)
		assert.Contains(t, d, "period_id")
		assert.Contains(t, d, "section_id")
		assert.Contains(t, d, "staff_id")
		_, err = e.tt.View(b.ctx, timetable.ViewFilter{SectionID: &a.c6A})
		assert.Equal(t, "section_not_found", errCode(t, err))
	})
}
