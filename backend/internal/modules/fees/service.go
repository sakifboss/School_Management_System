package fees

import (
	"context"
	"io"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees/feesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// Service is the fees module's public API.
type Service interface {
	ListFeeHeads(ctx context.Context) ([]FeeHead, error)
	CreateFeeHead(ctx context.Context, in FeeHeadInput) (FeeHead, error)
	UpdateFeeHead(ctx context.Context, id uuid.UUID, in FeeHeadInput) (FeeHead, error)
	DeleteFeeHead(ctx context.Context, id uuid.UUID) error

	ListFeeStructures(ctx context.Context, yearID, classID *uuid.UUID) ([]FeeStructure, error)
	CreateFeeStructure(ctx context.Context, in FeeStructureInput) (FeeStructure, error)
	UpdateFeeStructure(ctx context.Context, id uuid.UUID, in FeeStructureInput) (FeeStructure, error)
	DeleteFeeStructure(ctx context.Context, id uuid.UUID) error

	// GenerateInvoices bills every active student for a month. Idempotent:
	// running it again only creates invoices that are still missing.
	GenerateInvoices(ctx context.Context, in GenerateInput) (GenerateResult, error)
	ListInvoices(ctx context.Context, f InvoiceFilter, p httpx.Page) ([]Invoice, int64, error)
	GetInvoice(ctx context.Context, id uuid.UUID) (Invoice, error)
	SetDiscount(ctx context.Context, id uuid.UUID, amountPoisha int64, reason string) (Invoice, error)
	CancelInvoice(ctx context.Context, id uuid.UUID, reason string) (Invoice, error)

	CollectPayment(ctx context.Context, in PaymentInput) (Payment, error)
	GetPayment(ctx context.Context, id uuid.UUID) (Payment, error)
	ReceiptPDF(ctx context.Context, paymentID uuid.UUID) (filename string, pdf io.Reader, err error)

	DueList(ctx context.Context, f InvoiceFilter, p httpx.Page) ([]Invoice, int64, DueTotals, error)
	// MonthSummary totals all non-cancelled invoices of a month (billed,
	// discount, paid, due), for dashboards.
	MonthSummary(ctx context.Context, month time.Time) (DueTotals, error)
	CollectionReport(ctx context.Context, from, to time.Time) (CollectionReport, error)
	Statement(ctx context.Context, enrollmentID uuid.UUID) (Statement, error)

	// Today is the current date in Asia/Dhaka.
	Today() time.Time
}

var _ Service = (*service)(nil)

type service struct {
	repo      *repository
	academics Academics
	students  Students
	schools   Schools
	pdf       PDFRenderer
	now       func() time.Time
}

// Deps groups the service's collaborators.
type Deps struct {
	Pool      *pgxpool.Pool
	Academics Academics
	Students  Students
	Schools   Schools     // for receipts; optional
	PDF       PDFRenderer // nil disables receipt PDFs
	Now       func() time.Time
}

// NewService builds the fees service.
func NewService(d Deps) Service {
	now := d.Now
	if now == nil {
		now = time.Now
	}
	return &service{
		repo: &repository{pool: d.Pool, q: feesdb.New(d.Pool)}, academics: d.Academics, students: d.Students,
		schools: d.Schools, pdf: d.PDF, now: now,
	}
}

func (s *service) Today() time.Time { return dateOnly(s.now().In(dhaka)) }
