package fees

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees/feesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Academics is what this module needs from the academics module.
type Academics interface {
	GetActiveAcademicYear(ctx context.Context) (academics.AcademicYear, error)
	GetAcademicYear(ctx context.Context, id uuid.UUID) (academics.AcademicYear, error)
	GetClass(ctx context.Context, id uuid.UUID) (academics.Class, error)
	ListClasses(ctx context.Context, p httpx.Page) ([]academics.Class, int64, error)
}

// Students is what this module needs from the students module.
type Students interface {
	ListRoster(ctx context.Context, sectionID, academicYearID uuid.UUID) ([]students.RosterEntry, error)
	DescribeEnrollments(ctx context.Context, ids []uuid.UUID) (map[uuid.UUID]students.EnrollmentInfo, error)
}

// SchoolInfo is printed on receipts.
type SchoolInfo struct {
	Name    string
	Address string
	Phone   string
}

// Schools provides the current school's details.
type Schools interface {
	CurrentSchool(ctx context.Context) (SchoolInfo, error)
}

// SchoolsFunc adapts a function to Schools.
type SchoolsFunc func(ctx context.Context) (SchoolInfo, error)

func (f SchoolsFunc) CurrentSchool(ctx context.Context) (SchoolInfo, error) { return f(ctx) }

// PDFRenderer turns HTML into PDF bytes.
type PDFRenderer interface {
	RenderPDF(ctx context.Context, html string) ([]byte, error)
}

var (
	ErrHeadNotFound      = httpx.NewError(http.StatusNotFound, "fee_head_not_found", "fee head not found")
	ErrStructureNotFound = httpx.NewError(http.StatusNotFound, "fee_structure_not_found", "fee structure not found")
	ErrInvoiceNotFound   = httpx.NewError(http.StatusNotFound, "invoice_not_found", "invoice not found")
	ErrPaymentNotFound   = httpx.NewError(http.StatusNotFound, "payment_not_found", "payment not found")
	ErrHeadInUse         = httpx.NewError(http.StatusConflict, "fee_head_in_use", "remove this head from all fee structures first")
	ErrInvoiceClosed     = httpx.NewError(http.StatusConflict, "invoice_closed", "this invoice is cancelled or already settled")
	ErrHasPayments       = httpx.NewError(http.StatusConflict, "invoice_has_payments", "an invoice with payments can't be cancelled")
	ErrPDFUnavailable    = httpx.NewError(http.StatusServiceUnavailable, "pdf_unavailable", "PDF rendering is not configured")
)

func errInvalid(details map[string]any) error {
	return httpx.NewError(http.StatusUnprocessableEntity, httpx.CodeValidation, "some fields are invalid").WithDetails(details)
}

type repository struct {
	pool *pgxpool.Pool
	q    *feesdb.Queries
}

func (r *repository) inTx(ctx context.Context, fn func(q *feesdb.Queries, tx pgx.Tx) error) error {
	return pgx.BeginFunc(ctx, r.pool, func(tx pgx.Tx) error {
		return fn(r.q.WithTx(tx), tx)
	})
}

func isNotFound(err error) bool { return errors.Is(err, pgx.ErrNoRows) }

func pgConstraint(err error) string {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return pgErr.ConstraintName
	}
	return ""
}

func wrap(op string, err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%s: %w", op, err)
}

// dhaka is Asia/Dhaka (fixed +06:00 fallback; Bangladesh has no DST).
var dhaka = func() *time.Location {
	if loc, err := time.LoadLocation("Asia/Dhaka"); err == nil {
		return loc
	}
	return time.FixedZone("BDT", 6*60*60)
}()

func dateOnly(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC)
}

func firstOfMonth(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, time.UTC)
}
