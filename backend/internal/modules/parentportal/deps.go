// Package parentportal is the Parents panel API (/parent/*): a logged-in
// guardian's own record, their linked children's profiles, attendance,
// class routines, exam results and fees, a dashboard per child, and the
// notice board.
//
// Security model: the guardian is found from the login, and a child id in a
// URL is only accepted when student_guardians links that child to this
// guardian (students.ChildProfile / ChildEnrollment check it). Any other id,
// existing or not, gets the same 404 student_not_found, so changing a URL
// can't reach — or even reveal — another student. Results and fees never
// take an enrollment id from the request: they use the verified child's own
// enrollments, and a payment receipt is only served when the payment is on
// one of that child's invoices. Every route also needs portal:guardian
// (only the guardian role has it), and nothing here writes.
package parentportal

import (
	"context"
	"io"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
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

// Exams is what the Parents panel needs from the exams module: published
// results of one enrollment (the module only returns published ones).
type Exams interface {
	EnrollmentResults(ctx context.Context, enrollmentID uuid.UUID) ([]exams.ResultSummary, error)
	StudentResult(ctx context.Context, examID, enrollmentID uuid.UUID) (exams.Marksheet, error)
	MarksheetPDF(ctx context.Context, examID, enrollmentID uuid.UUID) (filename string, pdf io.Reader, err error)
}

// Fees is what the Parents panel needs from the fees module.
type Fees interface {
	Statement(ctx context.Context, enrollmentID uuid.UUID) (fees.Statement, error)
	ReceiptPDF(ctx context.Context, paymentID uuid.UUID) (filename string, pdf io.Reader, err error)
}

// Notices is the notice board. The notices module applies its own
// visibility rules (audience roles, the children's classes and sections).
type Notices interface {
	ListNotices(ctx context.Context, f notices.ListFilter, p httpx.Page) ([]notices.Notice, int64, error)
	GetNotice(ctx context.Context, id uuid.UUID) (notices.Notice, error)
	OpenAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (notices.Attachment, io.ReadCloser, error)
}

// Deps are the services the Parents panel reads from.
type Deps struct {
	Students Students
	Pages    Pages
	Exams    Exams
	Fees     Fees
	Notices  Notices
	Now      func() time.Time // nil = time.Now; tests pin "now"
}
