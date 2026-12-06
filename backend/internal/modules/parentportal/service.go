package parentportal

import (
	"context"
	"io"
	"slices"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/studentportal"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Service is the Parents panel. Every method works on the logged-in
// guardian and their linked children only (see the package comment).
type Service interface {
	// Me is the guardian's own record and their linked children.
	Me(ctx context.Context) (Me, error)
	// Child is a linked child's profile with their current enrollment.
	Child(ctx context.Context, studentID uuid.UUID) (studentportal.Profile, error)
	// ChildAttendance is one month of a linked child's register (zero month = this month).
	ChildAttendance(ctx context.Context, studentID uuid.UUID, month time.Time) (studentportal.Attendance, error)
	// ChildRoutine is a linked child's class routine with today's and the next class.
	ChildRoutine(ctx context.Context, studentID uuid.UUID) (studentportal.Routine, error)
	// Dashboard is the guardian, their children and one child's day
	// (studentID nil = the first child).
	Dashboard(ctx context.Context, studentID *uuid.UUID) (Dashboard, error)

	// ChildResults lists a linked child's published exam results this
	// academic year (404 not_enrolled when not enrolled this year).
	ChildResults(ctx context.Context, studentID uuid.UUID) (Results, error)
	// ChildMarksheet is one published exam's marksheet of a linked child.
	ChildMarksheet(ctx context.Context, studentID, examID uuid.UUID) (exams.Marksheet, error)
	// ChildMarksheetPDF is that marksheet as a PDF.
	ChildMarksheetPDF(ctx context.Context, studentID, examID uuid.UUID) (filename string, pdf io.Reader, err error)
	// ChildFees is a linked child's fee statement over all their
	// enrollments (unpaid bills from an earlier year still count).
	ChildFees(ctx context.Context, studentID uuid.UUID) (FeeStatement, error)
	// ChildReceiptPDF is the receipt of a payment on one of the child's invoices.
	ChildReceiptPDF(ctx context.Context, studentID, paymentID uuid.UUID) (filename string, pdf io.Reader, err error)

	// Notices is the guardian's notice board: school-wide notices and those
	// for their children's classes and sections, newest (pinned) first.
	Notices(ctx context.Context, p httpx.Page) ([]notices.Notice, int64, error)
	// Notice is one notice from that board (404 for any other).
	Notice(ctx context.Context, id uuid.UUID) (notices.Notice, error)
	// NoticeAttachment opens a file of a notice on the board; the caller closes it.
	NoticeAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (notices.Attachment, io.ReadCloser, error)
}

// Me is the logged-in guardian with their children.
type Me struct {
	Guardian students.Guardian
	Children []students.Child
}

// Dashboard is the Parents panel home page.
type Dashboard struct {
	Me
	Date      time.Time
	StudentID *uuid.UUID               // the child shown (nil: no linked children)
	Child     *studentportal.Dashboard // that child's dashboard
}

type service struct{ d Deps }

// NewService builds the Parents panel service.
func NewService(d Deps) Service { return &service{d: d} }

func dhaka() *time.Location {
	if loc, err := time.LoadLocation("Asia/Dhaka"); err == nil {
		return loc
	}
	return time.FixedZone("BDT", 6*3600) // no tzdata: Dhaka has no DST
}

func (s *service) today() time.Time {
	now := time.Now()
	if s.d.Now != nil {
		now = s.d.Now()
	}
	now = now.In(dhaka())
	return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
}

// child is the Subject for one linked child. The students module checks
// the link on every call, so an id that isn't the guardian's never gets
// past the first lookup.
func (s *service) child(id uuid.UUID) studentportal.Subject {
	return studentportal.Subject{
		Profile:    func(ctx context.Context) (students.Profile, error) { return s.d.Students.ChildProfile(ctx, id) },
		Enrollment: func(ctx context.Context) (students.Enrollment, error) { return s.d.Students.ChildEnrollment(ctx, id) },
	}
}

func (s *service) Me(ctx context.Context) (Me, error) {
	g, err := s.d.Students.CurrentGuardian(ctx)
	if err != nil {
		return Me{}, err // 404 not_guardian: the login has no guardian record
	}
	kids, err := s.d.Students.MyChildren(ctx)
	if err != nil {
		return Me{}, err
	}
	return Me{Guardian: g, Children: kids}, nil
}

func (s *service) Child(ctx context.Context, id uuid.UUID) (studentportal.Profile, error) {
	return s.d.Pages.ProfileOf(ctx, s.child(id))
}

func (s *service) ChildAttendance(ctx context.Context, id uuid.UUID, month time.Time) (studentportal.Attendance, error) {
	return s.d.Pages.AttendanceOf(ctx, s.child(id), month)
}

func (s *service) ChildRoutine(ctx context.Context, id uuid.UUID) (studentportal.Routine, error) {
	return s.d.Pages.RoutineOf(ctx, s.child(id))
}

func (s *service) Dashboard(ctx context.Context, studentID *uuid.UUID) (Dashboard, error) {
	me, err := s.Me(ctx)
	if err != nil {
		return Dashboard{}, err
	}
	out := Dashboard{Me: me, Date: s.today()}
	if len(me.Children) == 0 {
		return out, nil // a guardian with no linked children yet: nothing to show
	}
	id := me.Children[0].ID
	if studentID != nil {
		if !slices.ContainsFunc(me.Children, func(c students.Child) bool { return c.ID == *studentID }) {
			return Dashboard{}, students.ErrStudentNotFound // not theirs
		}
		id = *studentID
	}
	d, err := s.d.Pages.DashboardOf(ctx, s.child(id))
	if err != nil {
		return Dashboard{}, err
	}
	out.StudentID, out.Child = &id, &d
	return out, nil
}
