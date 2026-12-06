// Package dashboard builds the per-role home screens (admin, teacher,
// accountant). It owns no tables: everything is read through the other
// modules' Service interfaces (CLAUDE.md rule 1), so the usual permission
// and section-scope rules of those modules apply to what each user sees.
package dashboard

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/activity"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/staff"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Consumer-side interfaces: each lists only the methods the dashboard
// calls, so tests can pass the real services (or fakes) and the dashboard
// can't accidentally depend on anything else.

type Students interface {
	ListStudents(ctx context.Context, f students.ListFilter, p httpx.Page) ([]students.ListItem, int64, error)
}

type Staff interface {
	ListStaff(ctx context.Context, f staff.StaffFilter, p httpx.Page) ([]staff.Staff, int64, error)
	MyProfile(ctx context.Context) (staff.Profile, error)
}

type Attendance interface {
	DailyReport(ctx context.Context, date time.Time, classID *uuid.UUID) ([]attendance.DailyRow, error)
	MonthlyReport(ctx context.Context, sectionID uuid.UUID, month time.Time) (attendance.MonthlyReport, error)
}

type Exams interface {
	ListExams(ctx context.Context, yearID, classID *uuid.UUID) ([]exams.Exam, error)
	MarksProgress(ctx context.Context, examID uuid.UUID, sectionIDs []uuid.UUID) ([]exams.MarksProgress, error)
}

// Timetable gives the teacher's week (today's classes, the next class).
type Timetable interface {
	View(ctx context.Context, f timetable.ViewFilter) (timetable.View, error)
}

type Fees interface {
	MonthSummary(ctx context.Context, month time.Time) (fees.DueTotals, error)
	DueList(ctx context.Context, f fees.InvoiceFilter, p httpx.Page) ([]fees.Invoice, int64, fees.DueTotals, error)
	CollectionReport(ctx context.Context, from, to time.Time) (fees.CollectionReport, error)
	Today() time.Time
}

type Academics interface {
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
	ListSections(ctx context.Context, classID uuid.UUID) ([]academics.Section, error)
	ListSubjects(ctx context.Context, search string, p httpx.Page) ([]academics.Subject, int64, error)
}

type Events interface {
	Upcoming(ctx context.Context, limit int) ([]events.Event, error)
}

type Activity interface {
	Recent(ctx context.Context, n int) ([]activity.Item, error)
}

type Notices interface {
	ListNotices(ctx context.Context, f notices.ListFilter, p httpx.Page) ([]notices.Notice, int64, error)
}

// missing reports errors that mean "nothing to show yet" rather than a
// failure: no active academic year (404) or today outside it (422). A new
// school's dashboard should still load.
func missing(err error) bool {
	if err == nil {
		return false
	}
	s := httpx.AsAppError(err).Status
	return s == 404 || s == 422
}
