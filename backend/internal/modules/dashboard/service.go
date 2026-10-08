package dashboard

import (
	"context"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// How many notices / payments a dashboard shows.
const (
	RecentNotices  = 5
	RecentPayments = 5
)

// Service is the dashboard module's public API.
type Service interface {
	Admin(ctx context.Context) (Admin, error)
	Teacher(ctx context.Context) (Teacher, error)
	Accountant(ctx context.Context) (Accountant, error)
}

var _ Service = (*service)(nil)

// Deps groups the modules the dashboard reads from.
type Deps struct {
	Students   Students
	Staff      Staff
	Attendance Attendance
	Exams      Exams
	Fees       Fees
	Notices    Notices
}

type service struct{ d Deps }

// NewService builds the dashboard service.
func NewService(d Deps) Service { return &service{d: d} }

// ---------------------------------------------------------------- types

// AttendanceToday sums today's attendance over a set of sections.
type AttendanceToday struct {
	Sections       int
	SectionsMarked int
	Enrolled       int
	Counts         attendance.Counts
	Unmarked       int
	Percentage     *float64 // nil when nothing is marked yet
}

// Collection is money received in a period.
type Collection struct {
	Count        int
	AmountPoisha int64
	ByMethod     map[string]int64
}

// FeesSnapshot is the fee position for this month and overall.
type FeesSnapshot struct {
	Month          time.Time
	ThisMonth      fees.DueTotals // invoices of this month (billed, paid, due)
	Outstanding    fees.DueTotals // every unpaid / partial invoice, any month
	CollectedToday Collection
	CollectedMonth Collection
	RecentPayments []fees.Payment // today's, newest first, at most 5
}

// Admin is the school-wide dashboard.
type Admin struct {
	Date           time.Time
	ActiveStudents int64
	ActiveStaff    int64
	Teachers       int64
	Attendance     AttendanceToday
	Fees           FeesSnapshot
	ExamsDraft     int
	ExamsPublished int
	Notices        []notices.Notice
}

// SectionToday is one of a teacher's sections with today's attendance.
type SectionToday struct {
	ClassID      uuid.UUID
	ClassName    string
	SectionID    uuid.UUID
	SectionName  string
	ClassTeacher bool
	Enrolled     int
	Marked       bool
	Counts       attendance.Counts
}

// Teacher is a teacher's own dashboard.
type Teacher struct {
	Date       time.Time
	Staff      staff.Staff
	Sections   []SectionToday
	Subjects   []staff.Assignment
	DraftExams []exams.Exam // draft exams of the classes they teach (marks entry still open)
	Notices    []notices.Notice
}

// Accountant is the accounts office dashboard.
type Accountant struct {
	Date    time.Time
	Fees    FeesSnapshot
	Notices []notices.Notice
}

// ---------------------------------------------------------------- admin

func (s *service) Admin(ctx context.Context) (Admin, error) {
	today := s.d.Fees.Today()
	out := Admin{Date: today}
	one := httpx.Page{Page: 1, PageSize: 1} // only the totals are needed

	_, n, err := s.d.Students.ListStudents(ctx, students.ListFilter{Status: students.StatusActive}, one)
	if err != nil && !missing(err) {
		return Admin{}, err
	}
	out.ActiveStudents = n
	if _, out.ActiveStaff, err = s.d.Staff.ListStaff(ctx, staff.StaffFilter{Status: staff.StatusActive}, one); err != nil {
		return Admin{}, err
	}
	if _, out.Teachers, err = s.d.Staff.ListStaff(ctx, staff.StaffFilter{Status: staff.StatusActive, StaffType: staff.TypeTeacher}, one); err != nil {
		return Admin{}, err
	}

	if out.Attendance, _, err = s.attendanceToday(ctx, today); err != nil {
		return Admin{}, err
	}
	if out.Fees, err = s.feesSnapshot(ctx, today); err != nil {
		return Admin{}, err
	}

	list, err := s.d.Exams.ListExams(ctx, nil, nil)
	if err != nil && !missing(err) {
		return Admin{}, err
	}
	for _, e := range list {
		if e.Status == exams.StatusDraft {
			out.ExamsDraft++
		} else {
			out.ExamsPublished++
		}
	}

	if out.Notices, err = s.recentNotices(ctx); err != nil {
		return Admin{}, err
	}
	return out, nil
}

// ---------------------------------------------------------------- teacher

func (s *service) Teacher(ctx context.Context) (Teacher, error) {
	today := s.d.Fees.Today()
	prof, err := s.d.Staff.MyProfile(ctx) // 404 not_staff for logins without a staff record
	if err != nil {
		return Teacher{}, err
	}
	out := Teacher{Date: today, Staff: prof.Staff, Subjects: prof.Assignments, Sections: []SectionToday{}, DraftExams: []exams.Exam{}}
	if out.Subjects == nil {
		out.Subjects = []staff.Assignment{}
	}

	// The teacher's sections: where they teach a subject or are class teacher.
	classTeacher := map[uuid.UUID]bool{}
	for _, ct := range prof.ClassTeacherOf {
		classTeacher[ct.SectionID] = true
	}
	mine := map[uuid.UUID]bool{}
	var classes []uuid.UUID
	add := func(classID, sectionID uuid.UUID) {
		mine[sectionID] = true
		if !slices.Contains(classes, classID) {
			classes = append(classes, classID)
		}
	}
	for _, a := range prof.Assignments {
		add(a.ClassID, a.SectionID)
	}
	for _, ct := range prof.ClassTeacherOf {
		add(ct.ClassID, ct.SectionID)
	}

	// DailyReport is section-scoped, so a teacher only gets their own rows;
	// the filter also keeps it right for teachers with sections:all.
	_, rows, err := s.attendanceToday(ctx, today)
	if err != nil {
		return Teacher{}, err
	}
	for _, r := range rows {
		if !mine[r.SectionID] {
			continue
		}
		out.Sections = append(out.Sections, SectionToday{
			ClassID: r.ClassID, ClassName: r.ClassName, SectionID: r.SectionID, SectionName: r.SectionName,
			ClassTeacher: classTeacher[r.SectionID], Enrolled: r.Enrolled, Marked: r.Counts.Marked() > 0, Counts: r.Counts,
		})
	}

	if len(classes) > 0 {
		list, err := s.d.Exams.ListExams(ctx, nil, nil)
		if err != nil && !missing(err) {
			return Teacher{}, err
		}
		for _, e := range list {
			if e.Status == exams.StatusDraft && slices.Contains(classes, e.ClassID) {
				out.DraftExams = append(out.DraftExams, e)
			}
		}
	}

	if out.Notices, err = s.recentNotices(ctx); err != nil {
		return Teacher{}, err
	}
	return out, nil
}

// ---------------------------------------------------------------- accountant

func (s *service) Accountant(ctx context.Context) (Accountant, error) {
	today := s.d.Fees.Today()
	snap, err := s.feesSnapshot(ctx, today)
	if err != nil {
		return Accountant{}, err
	}
	ns, err := s.recentNotices(ctx)
	if err != nil {
		return Accountant{}, err
	}
	return Accountant{Date: today, Fees: snap, Notices: ns}, nil
}

// ---------------------------------------------------------------- pieces

// attendanceToday sums the caller's visible sections for the day and also
// returns the per-section rows.
func (s *service) attendanceToday(ctx context.Context, day time.Time) (AttendanceToday, []attendance.DailyRow, error) {
	rows, err := s.d.Attendance.DailyReport(ctx, day, nil)
	if missing(err) {
		return AttendanceToday{}, nil, nil
	}
	if err != nil {
		return AttendanceToday{}, nil, err
	}
	var a AttendanceToday
	for _, r := range rows {
		a.Sections++
		if r.Counts.Marked() > 0 {
			a.SectionsMarked++
		}
		a.Enrolled += r.Enrolled
		a.Unmarked += r.Unmarked
		a.Counts = a.Counts.Add(r.Counts)
	}
	if pct, ok := attendance.Percentage(a.Counts); ok {
		a.Percentage = &pct
	}
	return a, rows, nil
}

func (s *service) feesSnapshot(ctx context.Context, today time.Time) (FeesSnapshot, error) {
	month := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
	out := FeesSnapshot{Month: month, RecentPayments: []fees.Payment{}}
	var err error
	if out.ThisMonth, err = s.d.Fees.MonthSummary(ctx, month); err != nil {
		return FeesSnapshot{}, err
	}
	if _, _, out.Outstanding, err = s.d.Fees.DueList(ctx, fees.InvoiceFilter{}, httpx.Page{Page: 1, PageSize: 1}); err != nil {
		return FeesSnapshot{}, err
	}
	day, err := s.d.Fees.CollectionReport(ctx, today, today)
	if err != nil {
		return FeesSnapshot{}, err
	}
	out.CollectedToday = Collection{Count: day.Count, AmountPoisha: day.AmountPoisha, ByMethod: day.ByMethod}
	// Payments come oldest first; take the newest RecentPayments.
	for i := len(day.Payments) - 1; i >= 0 && len(out.RecentPayments) < RecentPayments; i-- {
		out.RecentPayments = append(out.RecentPayments, day.Payments[i])
	}
	mon, err := s.d.Fees.CollectionReport(ctx, month, today)
	if err != nil {
		return FeesSnapshot{}, err
	}
	out.CollectedMonth = Collection{Count: mon.Count, AmountPoisha: mon.AmountPoisha, ByMethod: mon.ByMethod}
	return out, nil
}

// recentNotices is the caller's own notice board (also for managers).
func (s *service) recentNotices(ctx context.Context) ([]notices.Notice, error) {
	list, _, err := s.d.Notices.ListNotices(ctx, notices.ListFilter{Board: true}, httpx.Page{Page: 1, PageSize: RecentNotices})
	if err != nil {
		return nil, err
	}
	return list, nil
}
