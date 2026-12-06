// Package studentportal is the Student panel API (/student/*): a logged-in
// student's own profile, attendance, class routine and dashboard.
//
// Security model: no endpoint here takes a student, enrollment or section
// id. The student is always found from the login (students.MyEnrollment),
// so editing a URL can never reach another student's records. Every route
// also needs the portal:student permission (only the student role has it).
package studentportal

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/attendance"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/events"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/timetable"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// PermStudent guards every /student route (seeded by migration 000015).
const PermStudent = "portal:student"

// PermGuardian guards every /parent route (Parents panel, migration 000016).
// It lives here because Scope needs it; parentportal re-exports it.
const PermGuardian = "portal:guardian"

// How many notices and events the student dashboard lists.
const (
	DashboardNotices = 5
	DashboardEvents  = 5
)

// Small consumer-side interfaces: only the methods this module calls.
// The real services satisfy them; tests could pass fakes.

type Students interface {
	MyProfile(ctx context.Context) (students.Profile, error)
	MyEnrollment(ctx context.Context) (students.Enrollment, error)
}

type Academics interface {
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
}

type AttendanceReader interface {
	StudentAttendance(ctx context.Context, enrollmentID uuid.UUID, from, to time.Time) (attendance.StudentAttendance, error)
	Today() time.Time
}

type Timetable interface {
	View(ctx context.Context, f timetable.ViewFilter) (timetable.View, error)
}

type Notices interface {
	ListNotices(ctx context.Context, f notices.ListFilter, p httpx.Page) ([]notices.Notice, int64, error)
}

type Events interface {
	Upcoming(ctx context.Context, limit int) ([]events.Event, error)
}

// Deps are the services the student panel reads from.
type Deps struct {
	Students   Students
	Academics  Academics
	Attendance AttendanceReader
	Timetable  Timetable
	Notices    Notices
	Events     Events
	Now        func() time.Time // nil = time.Now; tests pin "now"
}
