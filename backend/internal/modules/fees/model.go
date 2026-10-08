// Package fees owns fee heads, fee structures, monthly invoices, payments
// (money receipts) and fee reports. Every amount is int64 poisha
// (1 BDT = 100 poisha); there are no floats anywhere in this module.
package fees

import (
	"time"

	"github.com/google/uuid"
)

// Fee frequencies.
const (
	Monthly = "monthly" // on every monthly invoice
	Yearly  = "yearly"  // once per enrollment, on its first invoice of the year
)

// Invoice statuses.
const (
	StatusUnpaid    = "unpaid"
	StatusPartial   = "partial"
	StatusPaid      = "paid"
	StatusWaived    = "waived" // fully discounted, nothing paid
	StatusCancelled = "cancelled"
)

// Payment methods. Online methods (bkash, nagad, sslcommerz) come in Phase 12.
const (
	MethodCash = "cash"
	MethodBank = "bank"
)

// Permissions (seeded by migration 000010).
const (
	PermRead     = "fees:read"
	PermWrite    = "fees:write"
	PermPayments = "payments:write"
	PermWaive    = "fees:waive"
)

// FeeHead is a kind of fee ("Tuition Fee").
type FeeHead struct {
	ID        uuid.UUID
	Name      string
	NameBn    string
	CreatedAt time.Time
	UpdatedAt time.Time
}

// FeeStructure is what a class pays for a head in a year.
type FeeStructure struct {
	ID             uuid.UUID
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	ClassName      string
	FeeHeadID      uuid.UUID
	FeeHeadName    string
	AmountPoisha   int64
	Frequency      string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

// Student identifies who an invoice or payment belongs to.
type Student struct {
	EnrollmentID uuid.UUID
	StudentCode  string
	FullName     string
	FullNameBn   string
	ClassName    string
	SectionName  string
	Roll         int
}

// InvoiceItem is one line of an invoice.
type InvoiceItem struct {
	FeeHeadID    uuid.UUID
	Description  string
	AmountPoisha int64
}

// Invoice is one student's bill for one month.
type Invoice struct {
	ID             uuid.UUID
	InvoiceNo      string
	Student        Student
	AcademicYearID uuid.UUID
	ClassID        uuid.UUID
	SectionID      uuid.UUID
	Period         time.Time // first day of the billed month
	IssueDate      time.Time
	DueDate        time.Time
	TotalPoisha    int64
	DiscountPoisha int64
	PaidPoisha     int64
	Status         string
	Items          []InvoiceItem
	Payments       []Payment
	CreatedAt      time.Time
}

// DuePoisha is what is still owed.
func (i Invoice) DuePoisha() int64 {
	if i.Status == StatusCancelled {
		return 0
	}
	return i.TotalPoisha - i.DiscountPoisha - i.PaidPoisha
}

// Payment is money received against an invoice (one money receipt).
type Payment struct {
	ID           uuid.UUID
	ReceiptNo    string
	InvoiceID    uuid.UUID
	InvoiceNo    string
	Student      Student
	AmountPoisha int64
	Method       string
	Reference    string
	Notes        string
	PaidAt       time.Time
	ReceivedBy   *uuid.UUID
}

// statusFor derives an invoice's status from its money. It is the only
// place that decides statuses, and it's pure, so it's unit-tested directly.
func statusFor(total, discount, paid int64, cancelled bool) string {
	switch due := total - discount - paid; {
	case cancelled:
		return StatusCancelled
	case due > 0 && paid > 0:
		return StatusPartial
	case due > 0:
		return StatusUnpaid
	case paid == 0 && discount > 0:
		return StatusWaived
	default:
		return StatusPaid
	}
}

// ---- inputs

// FeeHeadInput creates or renames a fee head.
type FeeHeadInput struct {
	Name   string
	NameBn string
}

// FeeStructureInput creates or changes a fee structure.
type FeeStructureInput struct {
	AcademicYearID *uuid.UUID // create only; nil = active year
	ClassID        uuid.UUID  // create only
	FeeHeadID      uuid.UUID  // create only
	AmountPoisha   int64
	Frequency      string
}

// GenerateInput generates invoices for one month.
type GenerateInput struct {
	Month   time.Time  // any day in the month to bill
	ClassID *uuid.UUID // nil = every class with a fee structure
	DueDay  int        // day of the month payment is due; 0 = 10
}

// GenerateResult tells what a generation run did.
type GenerateResult struct {
	Period  time.Time
	Created int // new invoices
	Skipped int // students who already had an invoice for the month
	NoFees  int // students with nothing to bill (no structure / yearly already billed)
}

// InvoiceFilter filters invoice lists.
type InvoiceFilter struct {
	Month        *time.Time
	ClassID      *uuid.UUID
	SectionID    *uuid.UUID
	EnrollmentID *uuid.UUID
	Status       string
	OnlyDue      bool
}

// PaymentInput records a payment.
type PaymentInput struct {
	InvoiceID    uuid.UUID
	AmountPoisha int64
	Method       string
	Reference    string
	Notes        string
}

// DueTotals sums the due list.
type DueTotals struct {
	Invoices       int64
	TotalPoisha    int64
	DiscountPoisha int64
	PaidPoisha     int64
	DuePoisha      int64
}

// CollectionDay is one day's collection.
type CollectionDay struct {
	Date         time.Time
	Count        int
	AmountPoisha int64
}

// CollectionReport summarizes payments received between two dates.
type CollectionReport struct {
	From, To     time.Time
	Count        int
	AmountPoisha int64
	ByMethod     map[string]int64
	ByDay        []CollectionDay
	Payments     []Payment
}

// Statement is one enrollment's fee history.
type Statement struct {
	Student        Student
	Invoices       []Invoice
	BilledPoisha   int64
	DiscountPoisha int64
	PaidPoisha     int64
	DuePoisha      int64
}
