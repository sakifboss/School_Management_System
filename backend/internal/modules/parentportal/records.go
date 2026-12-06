package parentportal

import (
	"context"
	"errors"
	"io"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/exams"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/notices"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Results is a linked child's published results in their current enrollment.
type Results struct {
	Enrollment students.Enrollment
	Results    []exams.ResultSummary // newest first, as the exams module lists them
}

// FeeYear is the fee statement of one of the child's enrollments.
type FeeYear struct {
	Enrollment students.Enrollment
	Statement  fees.Statement
}

// FeeStatement is a linked child's fees over all their enrollments.
type FeeStatement struct {
	Student                              students.Student
	Date                                 time.Time // today (Dhaka)
	Billed, Discount, Paid, Due, Overdue int64     // poisha, cancelled invoices left out
	Years                                []FeeYear // newest year first
}

// ------------------------------------------------------------------ results

// ChildResults uses the child's own active-year enrollment (ChildEnrollment
// checks the guardian link), never an id from the request.
func (s *service) ChildResults(ctx context.Context, id uuid.UUID) (Results, error) {
	e, err := s.d.Students.ChildEnrollment(ctx, id)
	if err != nil {
		return Results{}, err
	}
	list, err := s.d.Exams.EnrollmentResults(ctx, e.ID)
	if err != nil {
		return Results{}, err
	}
	if list == nil {
		list = []exams.ResultSummary{}
	}
	return Results{Enrollment: e, Results: list}, nil
}

// resultErr hides a draft exam behind the same 404 as "no result": a parent
// only ever sees published results.
func resultErr(err error) error {
	if errors.Is(err, exams.ErrNotPublished) || errors.Is(err, exams.ErrExamNotFound) {
		return exams.ErrResultNotFound
	}
	return err
}

func (s *service) ChildMarksheet(ctx context.Context, id, examID uuid.UUID) (exams.Marksheet, error) {
	e, err := s.d.Students.ChildEnrollment(ctx, id)
	if err != nil {
		return exams.Marksheet{}, err
	}
	m, err := s.d.Exams.StudentResult(ctx, examID, e.ID)
	return m, resultErr(err)
}

func (s *service) ChildMarksheetPDF(ctx context.Context, id, examID uuid.UUID) (string, io.Reader, error) {
	e, err := s.d.Students.ChildEnrollment(ctx, id)
	if err != nil {
		return "", nil, err
	}
	name, pdf, err := s.d.Exams.MarksheetPDF(ctx, examID, e.ID)
	return name, pdf, resultErr(err)
}

// ------------------------------------------------------------------ fees

// ChildFees adds up the statements of every enrollment of the child
// (ChildProfile checks the guardian link and lists them, newest first).
func (s *service) ChildFees(ctx context.Context, id uuid.UUID) (FeeStatement, error) {
	p, err := s.d.Students.ChildProfile(ctx, id)
	if err != nil {
		return FeeStatement{}, err
	}
	today := s.today()
	out := FeeStatement{Student: p.Student, Date: today, Years: make([]FeeYear, 0, len(p.Enrollments))}
	for _, e := range p.Enrollments {
		st, err := s.d.Fees.Statement(ctx, e.ID)
		if err != nil {
			return FeeStatement{}, err
		}
		out.Billed += st.BilledPoisha
		out.Discount += st.DiscountPoisha
		out.Paid += st.PaidPoisha
		out.Due += st.DuePoisha
		for _, inv := range st.Invoices {
			// Overdue: still owed after its due date (the due date itself is not late).
			if inv.Status != fees.StatusCancelled && inv.DuePoisha() > 0 && inv.DueDate.Before(today) {
				out.Overdue += inv.DuePoisha()
			}
		}
		out.Years = append(out.Years, FeeYear{Enrollment: e, Statement: st})
	}
	return out, nil
}

// ChildReceiptPDF serves a receipt only when the payment is on one of the
// child's own invoices; any other payment id gets 404 payment_not_found.
func (s *service) ChildReceiptPDF(ctx context.Context, id, paymentID uuid.UUID) (string, io.Reader, error) {
	f, err := s.ChildFees(ctx, id)
	if err != nil {
		return "", nil, err
	}
	for _, y := range f.Years {
		for _, inv := range y.Statement.Invoices {
			for _, p := range inv.Payments {
				if p.ID == paymentID {
					return s.d.Fees.ReceiptPDF(ctx, paymentID)
				}
			}
		}
	}
	return "", nil, fees.ErrPaymentNotFound
}

// ------------------------------------------------------------------ notices

// Notices is the board view: the notices module picks what a guardian sees
// from their role and their children's sections (studentportal.Scope).
func (s *service) Notices(ctx context.Context, p httpx.Page) ([]notices.Notice, int64, error) {
	return s.d.Notices.ListNotices(ctx, notices.ListFilter{Board: true}, p)
}

func (s *service) Notice(ctx context.Context, id uuid.UUID) (notices.Notice, error) {
	return s.d.Notices.GetNotice(ctx, id)
}

func (s *service) NoticeAttachment(ctx context.Context, noticeID, attachmentID uuid.UUID) (notices.Attachment, io.ReadCloser, error) {
	return s.d.Notices.OpenAttachment(ctx, noticeID, attachmentID)
}
