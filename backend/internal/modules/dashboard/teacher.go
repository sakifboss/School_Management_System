package dashboard

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
)

// Teacher panel T1: the parts of the teacher's dashboard that come from the
// routine, the exams and this month's attendance.

// UpcomingExams is how many coming exams a teacher's dashboard lists.
const UpcomingExams = 5

// NextClass is the teacher's next class: later today, or on the next day
// with classes in the routine (Date says which day).
type NextClass struct {
	Date  time.Time
	Entry timetable.Entry
}

// PendingMarks is one subject of a draft exam, in one of the teacher's
// sections, with marks still to enter.
type PendingMarks struct {
	Exam       exams.Exam
	Assignment staff.Assignment
	Progress   exams.MarksProgress
}

// SectionMonth is a section's attendance this month so far.
type SectionMonth struct {
	SectionID   uuid.UUID
	ClassName   string
	SectionName string
	Counts      attendance.Counts
}

var weekdayCodes = map[time.Weekday]string{
	time.Saturday: "sat", time.Sunday: "sun", time.Monday: "mon", time.Tuesday: "tue",
	time.Wednesday: "wed", time.Thursday: "thu", time.Friday: "fri",
}

func dhaka() *time.Location {
	if loc, err := time.LoadLocation("Asia/Dhaka"); err == nil {
		return loc
	}
	return time.FixedZone("BDT", 6*3600) // no tzdata: Dhaka has no DST
}

func (s *service) now() time.Time {
	if s.d.Now != nil {
		return s.d.Now().In(dhaka())
	}
	return time.Now().In(dhaka())
}

// routine fills TodayClasses and NextClass from the teacher's week.
// No timetable (no periods, no active year) simply leaves them empty.
func (s *service) routine(ctx context.Context, out *Teacher, staffID uuid.UUID) error {
	if s.d.Timetable == nil {
		return nil
	}
	v, err := s.d.Timetable.View(ctx, timetable.ViewFilter{StaffID: &staffID})
	if missing(err) {
		return nil
	}
	if err != nil {
		return err
	}
	now := s.now()
	minute := now.Hour()*60 + now.Minute()
	byDay := map[string][]timetable.Entry{}
	for _, e := range v.Entries {
		byDay[e.Day] = append(byDay[e.Day], e)
	}
	for _, list := range byDay {
		slices.SortFunc(list, func(a, b timetable.Entry) int { return a.StartMinute - b.StartMinute })
	}
	out.TodayClasses = byDay[weekdayCodes[now.Weekday()]]
	if out.TodayClasses == nil {
		out.TodayClasses = []timetable.Entry{}
	}
	for _, e := range out.TodayClasses {
		if e.StartMinute > minute {
			out.NextClass = &NextClass{Date: out.Date, Entry: e}
			return nil
		}
	}
	for d := 1; d <= 7; d++ {
		day := out.Date.AddDate(0, 0, d)
		if list := byDay[weekdayCodes[day.Weekday()]]; len(list) > 0 {
			out.NextClass = &NextClass{Date: day, Entry: list[0]}
			return nil
		}
	}
	return nil
}

// examsOverview fills UpcomingExams (exams of the teacher's classes not
// over yet, soonest first) and PendingMarks (draft exams' subjects the
// teacher teaches, with marks left to enter).
func (s *service) examsOverview(ctx context.Context, out *Teacher, list []exams.Exam, classes []uuid.UUID, mine []staff.Assignment) error {
	for _, e := range list {
		if !slices.Contains(classes, e.ClassID) {
			continue
		}
		end := e.EndDate
		if end == nil {
			end = e.StartDate
		}
		if e.StartDate != nil && !end.Before(out.Date) {
			out.UpcomingExams = append(out.UpcomingExams, e)
		}
	}
	slices.SortFunc(out.UpcomingExams, func(a, b exams.Exam) int { return a.StartDate.Compare(*b.StartDate) })
	if len(out.UpcomingExams) > UpcomingExams {
		out.UpcomingExams = out.UpcomingExams[:UpcomingExams]
	}

	for _, e := range out.DraftExams {
		var sections []uuid.UUID
		for _, a := range mine {
			if a.ClassID == e.ClassID && !slices.Contains(sections, a.SectionID) {
				sections = append(sections, a.SectionID)
			}
		}
		if len(sections) == 0 {
			continue // class teacher only: no subject of theirs in this exam
		}
		progress, err := s.d.Exams.MarksProgress(ctx, e.ID, sections)
		if err != nil {
			return err
		}
		for _, p := range progress {
			if p.Left() <= 0 {
				continue
			}
			for _, a := range mine {
				if a.SectionID == p.SectionID && a.SubjectID == p.SubjectID {
					out.PendingMarks = append(out.PendingMarks, PendingMarks{Exam: e, Assignment: a, Progress: p})
				}
			}
		}
	}
	return nil
}

// attendanceMonth sums each of the teacher's sections' attendance from the
// 1st of the month to today.
func (s *service) attendanceMonth(ctx context.Context, out *Teacher) error {
	month := time.Date(out.Date.Year(), out.Date.Month(), 1, 0, 0, 0, 0, out.Date.Location())
	for _, sec := range out.Sections {
		rep, err := s.d.Attendance.MonthlyReport(ctx, sec.SectionID, month)
		if missing(err) {
			continue
		}
		if err != nil {
			return err
		}
		var c attendance.Counts
		for _, r := range rep.Rows {
			c = c.Add(r.Counts)
		}
		out.AttendanceMonth = append(out.AttendanceMonth, SectionMonth{
			SectionID: sec.SectionID, ClassName: sec.ClassName, SectionName: sec.SectionName, Counts: c,
		})
	}
	return nil
}
