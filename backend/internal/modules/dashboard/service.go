package dashboard

import (
	"context"
	"net/http"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// How many notices / payments / events / activity items a dashboard shows.
const (
	RecentNotices  = 5
	RecentPayments = 5
	UpcomingEvents = 5
	RecentActivity = 10
)

// MaxPeriodDays bounds the admin dashboard's fee period (from..to).
const MaxPeriodDays = 366

// AdminOptions are the admin dashboard's query options. From/To nil =
// this month so far.
type AdminOptions struct {
	From *time.Time
	To   *time.Time
}

// Service is the dashboard module's public API.
type Service interface {
	Admin(ctx context.Context, o AdminOptions) (Admin, error)
	Teacher(ctx context.Context) (Teacher, error)
	Accountant(ctx context.Context) (Accountant, error)
}

var _ Service = (*service)(nil)

// Deps groups the modules the dashboard reads from.
type Deps struct {
	Academics  Academics
	Events     Events
	Activity   Activity
	Students   Students
	Staff      Staff
	Attendance Attendance
	Exams      Exams
	Fees       Fees
	Notices    Notices
	Timetable  Timetable        // nil: no routine on the teacher dashboard
	Now        func() time.Time // nil = time.Now (tests pin the time of day)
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

// Period is money received from From to To (inclusive days).
type Period struct {
	From time.Time
	To   time.Time
	Collection
}

// Admin is the school-wide dashboard.
type Admin struct {
	Date           time.Time
	ActiveStudents int64
	ActiveStaff    int64 // everyone on the staff, teachers included
	Teachers       int64
	OtherStaff     int64 // ActiveStaff - Teachers
	Classes        int64
	Sections       int64
	Subjects       int64
	Attendance     AttendanceToday
	Fees           FeesSnapshot
	FeesPeriod     Period
	ExamsDraft     int
	ExamsPublished int
	Notices        []notices.Notice
	Events         []events.Event
	Activity       []activity.Item // nil when the caller can't read the audit log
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
	Events     []events.Event

	// Teacher panel T1
	TodayClasses    []timetable.Entry // today's classes, by start time
	NextClass       *NextClass        // nil: nothing in the routine
	UpcomingExams   []exams.Exam      // their classes' exams not over yet, soonest first
	PendingMarks    []PendingMarks    // their subjects in draft exams with marks left
	AttendanceMonth []SectionMonth    // their sections' attendance this month so far
}

// Accountant is the accounts office dashboard.
type Accountant struct {
	Date    time.Time
	Fees    FeesSnapshot
	Notices []notices.Notice
	Events  []events.Event
}

// ---------------------------------------------------------------- admin

func (s *service) Admin(ctx context.Context, o AdminOptions) (Admin, error) {
	today := s.d.Fees.Today()
	from, to, err := period(o, today)
	if err != nil {
		return Admin{}, err
	}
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
	out.OtherStaff = out.ActiveStaff - out.Teachers
	if out.Classes, out.Sections, out.Subjects, err = s.academicCounts(ctx); err != nil {
		return Admin{}, err
	}

	if out.Attendance, _, err = s.attendanceToday(ctx, today); err != nil {
		return Admin{}, err
	}
	if out.Fees, err = s.feesSnapshot(ctx, today); err != nil {
		return Admin{}, err
	}
	rep, err := s.d.Fees.CollectionReport(ctx, from, to)
	if err != nil {
		return Admin{}, err
	}
	out.FeesPeriod = Period{From: from, To: to, Collection: Collection{Count: rep.Count, AmountPoisha: rep.AmountPoisha, ByMethod: rep.ByMethod}}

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
	if out.Events, err = s.upcomingEvents(ctx); err != nil {
		return Admin{}, err
	}
	if p := auth.FromContext(ctx); p != nil && p.Has(activity.PermRead) {
		if out.Activity, err = s.d.Activity.Recent(ctx, RecentActivity); err != nil {
			return Admin{}, err
		}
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
	out := Teacher{
		Date: today, Staff: prof.Staff, Subjects: prof.Assignments, Sections: []SectionToday{}, DraftExams: []exams.Exam{},
		TodayClasses: []timetable.Entry{}, UpcomingExams: []exams.Exam{}, PendingMarks: []PendingMarks{}, AttendanceMonth: []SectionMonth{},
	}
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
		if err := s.examsOverview(ctx, &out, list, classes, prof.Assignments); err != nil {
			return Teacher{}, err
		}
	}
	if err := s.routine(ctx, &out, prof.ID); err != nil {
		return Teacher{}, err
	}
	if err := s.attendanceMonth(ctx, &out); err != nil {
		return Teacher{}, err
	}

	if out.Notices, err = s.recentNotices(ctx); err != nil {
		return Teacher{}, err
	}
	if out.Events, err = s.upcomingEvents(ctx); err != nil {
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
	evs, err := s.upcomingEvents(ctx)
	if err != nil {
		return Accountant{}, err
	}
	return Accountant{Date: today, Fees: snap, Notices: ns, Events: evs}, nil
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

// period works out the fee period: both given, or neither (this month so
// far). A pure function so the rules are easy to test.
func period(o AdminOptions, today time.Time) (from, to time.Time, err error) {
	switch {
	case o.From == nil && o.To == nil:
		return time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC), today, nil
	case o.From == nil || o.To == nil:
		return from, to, errInvalid(map[string]any{"from": "give both from and to, or neither"})
	case o.To.Before(*o.From):
		return from, to, errInvalid(map[string]any{"to": "must be on or after from"})
	case o.To.Sub(*o.From) > MaxPeriodDays*24*time.Hour:
		return from, to, errInvalid(map[string]any{"to": "the period can be at most 366 days"})
	}
	return *o.From, *o.To, nil
}

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

// academicCounts counts classes, their sections and the subjects offered.
func (s *service) academicCounts(ctx context.Context) (classes, sections, subjects int64, err error) {
	for page := 1; ; page++ {
		list, total, err := s.d.Academics.ListClasses(ctx, httpx.Page{Page: page, PageSize: httpx.MaxPageSize})
		if err != nil {
			return 0, 0, 0, err
		}
		classes = total
		for _, c := range list {
			secs, err := s.d.Academics.ListSections(ctx, c.ID)
			if err != nil {
				return 0, 0, 0, err
			}
			sections += int64(len(secs))
		}
		if len(list) < httpx.MaxPageSize {
			break
		}
	}
	if _, subjects, err = s.d.Academics.ListSubjects(ctx, "", httpx.Page{Page: 1, PageSize: 1}); err != nil {
		return 0, 0, 0, err
	}
	return classes, sections, subjects, nil
}

// upcomingEvents is the caller's next calendar events (none without
// events:read).
func (s *service) upcomingEvents(ctx context.Context) ([]events.Event, error) {
	if p := auth.FromContext(ctx); p == nil || !p.Has(events.PermRead) {
		return []events.Event{}, nil
	}
	return s.d.Events.Upcoming(ctx, UpcomingEvents)
}

// recentNotices is the caller's own notice board (also for managers).
func (s *service) recentNotices(ctx context.Context) ([]notices.Notice, error) {
	list, _, err := s.d.Notices.ListNotices(ctx, notices.ListFilter{Board: true}, httpx.Page{Page: 1, PageSize: RecentNotices})
	if err != nil {
		return nil, err
	}
	return list, nil
}
