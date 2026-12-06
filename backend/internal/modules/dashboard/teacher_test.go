package dashboard_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

func ptr[T any](v T) *T { return &v }

// Teacher panel T1: today's classes and the next one, upcoming exams, marks
// left to enter and this month's attendance. "Now" is Sunday 15 March 11:00.
func TestTeacherPanelDashboard(t *testing.T) {
	e := newEnv(t)
	s := e.newSchool(t)

	me, err := e.sf.MyProfile(s.teacher)
	require.NoError(t, err)
	subs, _, err := e.ac.ListSubjects(s.ctx, "", httpx.Page{Page: 1, PageSize: 10})
	require.NoError(t, err)
	bangla := subs[0].ID
	// Karim teaches Bangla in 6-A (and is its class teacher).
	_, err = e.sf.CreateAssignment(s.ctx, staff.AssignmentInput{StaffID: me.ID, SectionID: s.sixA, SubjectID: bangla})
	require.NoError(t, err)

	t.Run("no routine yet: empty lists, no next class", func(t *testing.T) {
		d, err := e.dash.Teacher(s.teacher)
		require.NoError(t, err)
		assert.Empty(t, d.TodayClasses)
		assert.Nil(t, d.NextClass)
	})

	// Routine: Sunday 1st (08:00) and 3rd (11:30) periods, Monday 2nd.
	period := func(name string, start, end int) uuid.UUID {
		p, err := e.tt.CreatePeriod(s.admin, timetable.PeriodInput{Name: name, StartMinute: start, EndMinute: end})
		require.NoError(t, err)
		return p.ID
	}
	first, second, third := period("1st period", 8*60, 8*60+45), period("2nd period", 10*60, 10*60+45), period("3rd period", 11*60+30, 12*60+15)
	for _, slot := range []struct {
		day string
		p   uuid.UUID
	}{{"sun", first}, {"sun", third}, {"mon", second}} {
		_, err := e.tt.CreateEntry(s.admin, timetable.EntryInput{Day: slot.day, PeriodID: slot.p, SectionID: s.sixA, SubjectID: bangla, StaffID: me.ID})
		require.NoError(t, err)
	}

	// Exams of Class 6: a draft half-yearly (Asif's marks in) and the annual
	// starting on the 20th; and a Class 7 exam that isn't Karim's.
	half, err := e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c6, Name: "Half Yearly", StartDate: ptr(day("2026-03-01")), EndDate: ptr(day("2026-03-16"))})
	require.NoError(t, err)
	_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c6, Name: "Annual", StartDate: ptr(day("2026-03-20"))})
	require.NoError(t, err)
	_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c6, Name: "Class test", StartDate: ptr(day("2026-02-01")), EndDate: ptr(day("2026-02-02"))})
	require.NoError(t, err)
	_, err = e.ex.CreateExam(s.admin, exams.ExamInput{ClassID: s.c7, Name: "Annual", StartDate: ptr(day("2026-03-18"))})
	require.NoError(t, err)
	require.Len(t, half.Subjects, 1)
	_, err = e.ex.SaveMarks(s.admin, half.ID, half.Subjects[0].ID, s.sixA, []exams.MarkInput{{EnrollmentID: s.asif, CQ: ptr(70)}})
	require.NoError(t, err)

	// Attendance today in 6-A: one present, one absent.
	_, err = e.att.Mark(s.teacher, s.sixA, now, []attendance.RecordInput{
		{EnrollmentID: s.asif, Status: "present"}, {EnrollmentID: s.bina, Status: "absent"},
	})
	require.NoError(t, err)

	d, err := e.dash.Teacher(s.teacher)
	require.NoError(t, err)

	t.Run("today's classes and the next one", func(t *testing.T) {
		require.Len(t, d.TodayClasses, 2, "Sunday's two classes, not Monday's")
		assert.Equal(t, "1st period", d.TodayClasses[0].PeriodName)
		assert.Equal(t, "3rd period", d.TodayClasses[1].PeriodName)
		assert.Equal(t, "Bangla", d.TodayClasses[1].SubjectName)
		require.NotNil(t, d.NextClass)
		assert.Equal(t, day("2026-03-15"), d.NextClass.Date)
		assert.Equal(t, "3rd period", d.NextClass.Entry.PeriodName, "11:30 is after 11:00")
	})

	t.Run("upcoming exams: own classes, not over, soonest first", func(t *testing.T) {
		names := []string{}
		for _, x := range d.UpcomingExams {
			names = append(names, x.Name)
		}
		assert.Equal(t, []string{"Half Yearly", "Annual"}, names, "the half-yearly runs to the 16th; the class test is over; Class 7 isn't Karim's")
		assert.Equal(t, s.c6, d.UpcomingExams[1].ClassID)
	})

	t.Run("marks left to enter, per subject and section", func(t *testing.T) {
		left := map[string][2]int{}
		for _, p := range d.PendingMarks {
			assert.Equal(t, s.sixA, p.Assignment.SectionID)
			left[p.Exam.Name] = [2]int{p.Progress.Entered, p.Progress.Expected}
		}
		assert.Equal(t, map[string][2]int{"Half Yearly": {1, 2}, "Annual": {0, 2}, "Class test": {0, 2}}, left)
	})

	t.Run("this month's attendance per section", func(t *testing.T) {
		require.Len(t, d.AttendanceMonth, 1)
		m := d.AttendanceMonth[0]
		assert.Equal(t, s.sixA, m.SectionID)
		assert.Equal(t, attendance.Counts{Present: 1, Absent: 1}, m.Counts)
	})

	t.Run("after the last class, the next one is Monday's", func(t *testing.T) {
		late := *e
		evening := now.Add(9 * time.Hour) // 20:00
		late.dash = newDashboard(e, func() time.Time { return evening })
		d, err := late.dash.Teacher(s.teacher)
		require.NoError(t, err)
		require.NotNil(t, d.NextClass)
		assert.Equal(t, day("2026-03-16"), d.NextClass.Date)
		assert.Equal(t, "2nd period", d.NextClass.Entry.PeriodName)
	})

	t.Run("all marks in: nothing pending for that exam", func(t *testing.T) {
		_, err := e.ex.SaveMarks(s.admin, half.ID, half.Subjects[0].ID, s.sixA, []exams.MarkInput{{EnrollmentID: s.bina, IsAbsent: true}})
		require.NoError(t, err)
		d, err := e.dash.Teacher(s.teacher)
		require.NoError(t, err)
		for _, p := range d.PendingMarks {
			assert.NotEqual(t, "Half Yearly", p.Exam.Name)
		}
	})
}
