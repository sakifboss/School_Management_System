// Package parentportal is the Parents panel API (/parent/*): a logged-in
// guardian's own record, their linked children's profiles, attendance and
// class routines, and a dashboard per child.
//
// Security model: the guardian is found from the login, and a child id in a
// URL is only accepted when student_guardians links that child to this
// guardian (students.ChildProfile / ChildEnrollment check it). Any other id,
// existing or not, gets the same 404 student_not_found, so changing a URL
// can't reach — or even reveal — another student. Every route also needs
// portal:guardian (only the guardian role has it), and nothing here writes.
package parentportal

import (
	"context"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
)

// PermGuardian guards every /parent route (seeded by migration 000016).
const PermGuardian = studentportal.PermGuardian

// Students is what the Parents panel needs from the students module.
type Students interface {
	CurrentGuardian(ctx context.Context) (students.Guardian, error)
	MyChildren(ctx context.Context) ([]students.Child, error)
	ChildProfile(ctx context.Context, studentID uuid.UUID) (students.Profile, error)
	ChildEnrollment(ctx context.Context, studentID uuid.UUID) (students.Enrollment, error)
}

// Pages builds the per-student pages; the Student panel service does it, so
// a parent sees exactly what their child sees.
type Pages interface {
	ProfileOf(ctx context.Context, who studentportal.Subject) (studentportal.Profile, error)
	AttendanceOf(ctx context.Context, who studentportal.Subject, month time.Time) (studentportal.Attendance, error)
	RoutineOf(ctx context.Context, who studentportal.Subject) (studentportal.Routine, error)
	DashboardOf(ctx context.Context, who studentportal.Subject) (studentportal.Dashboard, error)
}

// Deps are the services the Parents panel reads from.
type Deps struct {
	Students Students
	Pages    Pages
	Now      func() time.Time // nil = time.Now; tests pin "now"
}
