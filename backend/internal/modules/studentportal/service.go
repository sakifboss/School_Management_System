package studentportal

import (
	"context"
	"net/http"
	"time"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Service is the Student panel. Every method works on the logged-in
// student only (see the package comment).
type Service interface {
	// Profile is the student's own record, current enrollment and guardians.
	Profile(ctx context.Context) (Profile, error)
	// Attendance is one month of the student's register (month is any day
	// in it; zero = this month) plus this academic year so far.
	Attendance(ctx context.Context, month time.Time) (Attendance, error)
	// Routine is the student's section routine with today's classes and the next one.
	Routine(ctx context.Context) (Routine, error)
	// Dashboard is the student's day: who they are, attendance, today's
	// classes, notices and upcoming events.
	Dashboard(ctx context.Context) (Dashboard, error)

	// The same pages for any Subject (the Parents panel passes a linked
	// child). The Subject's functions do the "may the caller see this
	// student" check; these methods add none of their own.
	ProfileOf(ctx context.Context, who Subject) (Profile, error)
	AttendanceOf(ctx context.Context, who Subject, month time.Time) (Attendance, error)
	RoutineOf(ctx context.Context, who Subject) (Routine, error)
	DashboardOf(ctx context.Context, who Subject) (Dashboard, error)
}

// Subject is whose pages are built: the logged-in student (Self) or, in the
// Parents panel, one linked child. Both functions run with the caller's
// context and must refuse students the caller may not see.
type Subject struct {
	Profile    func(ctx context.Context) (students.Profile, error)
	Enrollment func(ctx context.Context) (students.Enrollment, error)
}

// Profile is what "My profile" shows.
type Profile struct {
	students.Profile
	// Enrollment is the active year's enrollment (nil: not enrolled this year).
	Enrollment *students.Enrollment
}

// Summary is attendance counts over a date range (no range when nothing to measure).
type Summary struct {
	From, To time.Time
	Counts   attendance.Counts
}

// Attendance is one month of the student's register.
type Attendance struct {
	Enrollment students.Enrollment
	Month      time.Time // first day
	From, To   time.Time // the part of the month inside the academic year, up to today
	Days       []attendance.Day
	Counts     attendance.Counts
	Year       Summary // the academic year so far
	YearName   string
}

// Routine is the student's section routine.
type Routine struct {
	Enrollment   students.Enrollment
	Date         time.Time // today (Dhaka)
	View         timetable.View
	TodayClasses []timetable.Entry
	NextClass    *timetable.NextClass
}

// Dashboard is the Student panel home page.
type Dashboard struct {
	Date         time.Time
	Profile      students.Profile
	Enrollment   *students.Enrollment
	TodayStatus  string  // today's attendance status; "" = not marked (or not enrolled)
	Month        Summary // this month so far
	Year         Summary // this academic year so far
	TodayClasses []timetable.Entry
	NextClass    *timetable.NextClass
	Notices      []notices.Notice
	Events       []events.Event
}

type service struct{ d Deps }

// NewService builds the Student panel service.
func NewService(d Deps) Service { return &service{d: d} }

// self is the logged-in student.
func (s *service) self() Subject {
	return Subject{Profile: s.d.Students.MyProfile, Enrollment: s.d.Students.MyEnrollment}
}

func (s *service) Profile(ctx context.Context) (Profile, error) { return s.ProfileOf(ctx, s.self()) }

func (s *service) Attendance(ctx context.Context, month time.Time) (Attendance, error) {
	return s.AttendanceOf(ctx, s.self(), month)
}

func (s *service) Routine(ctx context.Context) (Routine, error) { return s.RoutineOf(ctx, s.self()) }

func (s *service) Dashboard(ctx context.Context) (Dashboard, error) {
	return s.DashboardOf(ctx, s.self())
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

func dateOf(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// missing: a 404 (not enrolled, no active year, no periods...) or 422 from
// a dependency means "nothing to show here", not a failure of the page.
func missing(err error) bool {
	if err == nil {
		return false
	}
	st := httpx.AsAppError(err).Status
	return st == http.StatusNotFound || st == http.StatusUnprocessableEntity
}

func (s *service) ProfileOf(ctx context.Context, who Subject) (Profile, error) {
	p, err := who.Profile(ctx)
	if err != nil {
		return Profile{}, err
	}
	out := Profile{Profile: p}
	e, err := who.Enrollment(ctx)
	switch {
	case err == nil:
		out.Enrollment = &e
	case !missing(err):
		return Profile{}, err
	}
	return out, nil
}

// year returns the enrollment's academic year.
func (s *service) year(ctx context.Context, e students.Enrollment) (academics.AcademicYear, error) {
	return s.d.Academics.GetAcademicYear(ctx, e.AcademicYearID)
}

// clip narrows from..to to the academic year and to today; ok=false when
// nothing is left (a month before the year, or in the future).
func clip(from, to time.Time, y academics.AcademicYear, today time.Time) (time.Time, time.Time, bool) {
	if ys := dateOf(y.StartDate); from.Before(ys) {
		from = ys
	}
	if ye := dateOf(y.EndDate); to.After(ye) {
		to = ye
	}
	if to.After(today) {
		to = today
	}
	return from, to, !to.Before(from)
}

// summary counts the student's register from..to (clipped as above).
func (s *service) summary(ctx context.Context, e students.Enrollment, y academics.AcademicYear, from, to, today time.Time) (Summary, []attendance.Day, error) {
	from, to, ok := clip(from, to, y, today)
	if !ok {
		return Summary{}, []attendance.Day{}, nil
	}
	a, err := s.d.Attendance.StudentAttendance(ctx, e.ID, from, to)
	if err != nil {
		return Summary{}, nil, err
	}
	return Summary{From: from, To: to, Counts: a.Counts}, a.Days, nil
}

func (s *service) AttendanceOf(ctx context.Context, who Subject, month time.Time) (Attendance, error) {
	e, err := who.Enrollment(ctx)
	if err != nil {
		return Attendance{}, err
	}
	y, err := s.year(ctx, e)
	if err != nil {
		return Attendance{}, err
	}
	today := dateOf(s.d.Attendance.Today())
	if month.IsZero() {
		month = today
	}
	first := time.Date(month.Year(), month.Month(), 1, 0, 0, 0, 0, time.UTC)
	last := first.AddDate(0, 1, -1)
	m, days, err := s.summary(ctx, e, y, first, last, today)
	if err != nil {
		return Attendance{}, err
	}
	yr, _, err := s.summary(ctx, e, y, dateOf(y.StartDate), dateOf(y.EndDate), today)
	if err != nil {
		return Attendance{}, err
	}
	return Attendance{
		Enrollment: e, Month: first, From: m.From, To: m.To, Days: days, Counts: m.Counts,
		Year: yr, YearName: y.Name,
	}, nil
}

func (s *service) RoutineOf(ctx context.Context, who Subject) (Routine, error) {
	e, err := who.Enrollment(ctx)
	if err != nil {
		return Routine{}, err
	}
	return s.routineFor(ctx, e)
}

func (s *service) routineFor(ctx context.Context, e students.Enrollment) (Routine, error) {
	now := s.now()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	yearID := e.AcademicYearID
	v, err := s.d.Timetable.View(ctx, timetable.ViewFilter{AcademicYearID: &yearID, SectionID: &e.SectionID})
	if err != nil {
		return Routine{}, err
	}
	todays, next := timetable.TodayAndNext(v.Entries, today, now)
	return Routine{Enrollment: e, Date: today, View: v, TodayClasses: todays, NextClass: next}, nil
}

func (s *service) DashboardOf(ctx context.Context, who Subject) (Dashboard, error) {
	p, err := who.Profile(ctx)
	if err != nil {
		return Dashboard{}, err // 404 not_student / student_not_found
	}
	now := s.now()
	out := Dashboard{
		Date: time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC), Profile: p,
		TodayClasses: []timetable.Entry{}, Notices: []notices.Notice{}, Events: []events.Event{},
	}

	// Not enrolled this year: the dashboard still shows the profile, notices and events.
	if e, err := who.Enrollment(ctx); err == nil {
		out.Enrollment = &e
		if err := s.dashboardEnrolled(ctx, &out, e); err != nil {
			return Dashboard{}, err
		}
	} else if !missing(err) {
		return Dashboard{}, err
	}

	list, _, err := s.d.Notices.ListNotices(ctx, notices.ListFilter{Board: true}, httpx.Page{Page: 1, PageSize: DashboardNotices})
	if err != nil {
		return Dashboard{}, err
	}
	out.Notices = list
	evs, err := s.d.Events.Upcoming(ctx, DashboardEvents)
	if err != nil {
		return Dashboard{}, err
	}
	out.Events = evs
	return out, nil
}

// dashboardEnrolled adds this month's and this year's attendance and
// today's classes. A missing routine (no periods yet) leaves them empty.
func (s *service) dashboardEnrolled(ctx context.Context, out *Dashboard, e students.Enrollment) error {
	y, err := s.year(ctx, e)
	if err != nil {
		return err
	}
	today := dateOf(s.d.Attendance.Today())
	first := time.Date(today.Year(), today.Month(), 1, 0, 0, 0, 0, time.UTC)
	var days []attendance.Day
	if out.Month, days, err = s.summary(ctx, e, y, first, today, today); err != nil {
		return err
	}
	for _, d := range days {
		if d.Date.Format(time.DateOnly) == today.Format(time.DateOnly) {
			out.TodayStatus = d.Status
		}
	}
	if out.Year, _, err = s.summary(ctx, e, y, dateOf(y.StartDate), dateOf(y.EndDate), today); err != nil {
		return err
	}
	r, err := s.routineFor(ctx, e)
	if missing(err) {
		return nil
	}
	if err != nil {
		return err
	}
	out.TodayClasses, out.NextClass = r.TodayClasses, r.NextClass
	return nil
}
