package fees

import (
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
)

// All amounts in the API are integer poisha (1 BDT = 100 poisha); the
// frontend formats them (CLAUDE.md frontend rule 7).

type feeHeadRequest struct {
	Name   string `json:"name" validate:"required,max=100"`
	NameBn string `json:"name_bn" validate:"max=100"`
}

type createStructureRequest struct {
	AcademicYearID *string `json:"academic_year_id" validate:"omitempty,uuid"`
	ClassID        string  `json:"class_id" validate:"required,uuid"`
	FeeHeadID      string  `json:"fee_head_id" validate:"required,uuid"`
	AmountPoisha   int64   `json:"amount_poisha" validate:"required,gt=0"`
	Frequency      string  `json:"frequency" validate:"required,oneof=monthly yearly"`
}

type updateStructureRequest struct {
	AmountPoisha int64  `json:"amount_poisha" validate:"required,gt=0"`
	Frequency    string `json:"frequency" validate:"required,oneof=monthly yearly"`
}

type generateRequest struct {
	Month   string  `json:"month" validate:"required"` // YYYY-MM
	ClassID *string `json:"class_id" validate:"omitempty,uuid"`
	DueDay  int     `json:"due_day" validate:"omitempty,gte=1,lte=28"`
}

type discountRequest struct {
	AmountPoisha int64  `json:"amount_poisha" validate:"gte=0"`
	Reason       string `json:"reason" validate:"required,max=300"`
}

type cancelRequest struct {
	Reason string `json:"reason" validate:"required,max=300"`
}

type paymentRequest struct {
	InvoiceID    string `json:"invoice_id" validate:"required,uuid"`
	AmountPoisha int64  `json:"amount_poisha" validate:"required,gt=0"`
	Method       string `json:"method" validate:"omitempty,oneof=cash bank"`
	Reference    string `json:"reference" validate:"max=100"`
	Notes        string `json:"notes" validate:"max=300"`
}

// ---------------------------------------------------------------- responses

type feeHeadResponse struct {
	ID        uuid.UUID `json:"id"`
	Name      string    `json:"name"`
	NameBn    string    `json:"name_bn"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

func toFeeHeadResponse(h FeeHead) feeHeadResponse {
	return feeHeadResponse{ID: h.ID, Name: h.Name, NameBn: h.NameBn, CreatedAt: h.CreatedAt, UpdatedAt: h.UpdatedAt}
}

type structureResponse struct {
	ID             uuid.UUID `json:"id"`
	AcademicYearID uuid.UUID `json:"academic_year_id"`
	ClassID        uuid.UUID `json:"class_id"`
	ClassName      string    `json:"class_name"`
	FeeHeadID      uuid.UUID `json:"fee_head_id"`
	FeeHeadName    string    `json:"fee_head_name"`
	AmountPoisha   int64     `json:"amount_poisha"`
	Frequency      string    `json:"frequency"`
	CreatedAt      time.Time `json:"created_at"`
	UpdatedAt      time.Time `json:"updated_at"`
}

func toStructureResponse(s FeeStructure) structureResponse {
	return structureResponse{
		ID: s.ID, AcademicYearID: s.AcademicYearID, ClassID: s.ClassID, ClassName: s.ClassName, FeeHeadID: s.FeeHeadID,
		FeeHeadName: s.FeeHeadName, AmountPoisha: s.AmountPoisha, Frequency: s.Frequency, CreatedAt: s.CreatedAt, UpdatedAt: s.UpdatedAt,
	}
}

type studentResponse struct {
	EnrollmentID uuid.UUID `json:"enrollment_id"`
	StudentCode  string    `json:"student_code"`
	FullName     string    `json:"full_name"`
	FullNameBn   string    `json:"full_name_bn"`
	ClassName    string    `json:"class_name"`
	SectionName  string    `json:"section_name"`
	Roll         int       `json:"roll"`
}

func toStudentResponse(s Student) studentResponse {
	return studentResponse{
		EnrollmentID: s.EnrollmentID, StudentCode: s.StudentCode, FullName: s.FullName, FullNameBn: s.FullNameBn,
		ClassName: s.ClassName, SectionName: s.SectionName, Roll: s.Roll,
	}
}

type itemResponse struct {
	FeeHeadID    uuid.UUID `json:"fee_head_id"`
	Description  string    `json:"description"`
	AmountPoisha int64     `json:"amount_poisha"`
}

type paymentResponse struct {
	ID           uuid.UUID       `json:"id"`
	ReceiptNo    string          `json:"receipt_no"`
	InvoiceID    uuid.UUID       `json:"invoice_id"`
	InvoiceNo    string          `json:"invoice_no"`
	Student      studentResponse `json:"student"`
	AmountPoisha int64           `json:"amount_poisha"`
	Method       string          `json:"method"`
	Reference    string          `json:"reference"`
	Notes        string          `json:"notes"`
	PaidAt       time.Time       `json:"paid_at"`
	ReceivedBy   *uuid.UUID      `json:"received_by"`
}

func toPaymentResponse(p Payment) paymentResponse {
	return paymentResponse{
		ID: p.ID, ReceiptNo: p.ReceiptNo, InvoiceID: p.InvoiceID, InvoiceNo: p.InvoiceNo, Student: toStudentResponse(p.Student),
		AmountPoisha: p.AmountPoisha, Method: p.Method, Reference: p.Reference, Notes: p.Notes, PaidAt: p.PaidAt, ReceivedBy: p.ReceivedBy,
	}
}

// InvoiceResponse is the JSON form of an invoice (exported for the Parents panel).
type InvoiceResponse struct {
	ID             uuid.UUID         `json:"id"`
	InvoiceNo      string            `json:"invoice_no"`
	Student        studentResponse   `json:"student"`
	ClassID        uuid.UUID         `json:"class_id"`
	SectionID      uuid.UUID         `json:"section_id"`
	Month          string            `json:"month"` // YYYY-MM
	IssueDate      httpx.Date        `json:"issue_date"`
	DueDate        httpx.Date        `json:"due_date"`
	TotalPoisha    int64             `json:"total_poisha"`
	DiscountPoisha int64             `json:"discount_poisha"`
	PaidPoisha     int64             `json:"paid_poisha"`
	DuePoisha      int64             `json:"due_poisha"`
	Status         string            `json:"status"`
	Items          []itemResponse    `json:"items"`
	Payments       []paymentResponse `json:"payments"`
	CreatedAt      time.Time         `json:"created_at"`
}

// ToInvoiceResponse maps an invoice, with its lines and payments, to JSON.
func ToInvoiceResponse(i Invoice) InvoiceResponse {
	out := InvoiceResponse{
		ID: i.ID, InvoiceNo: i.InvoiceNo, Student: toStudentResponse(i.Student), ClassID: i.ClassID, SectionID: i.SectionID,
		Month: i.Period.Format("2006-01"), IssueDate: httpx.NewDate(i.IssueDate), DueDate: httpx.NewDate(i.DueDate),
		TotalPoisha: i.TotalPoisha, DiscountPoisha: i.DiscountPoisha, PaidPoisha: i.PaidPoisha, DuePoisha: i.DuePoisha(),
		Status: i.Status, Items: make([]itemResponse, len(i.Items)), Payments: mapSlice(i.Payments, toPaymentResponse), CreatedAt: i.CreatedAt,
	}
	for j, it := range i.Items {
		out.Items[j] = itemResponse{FeeHeadID: it.FeeHeadID, Description: it.Description, AmountPoisha: it.AmountPoisha}
	}
	return out
}

type generateResponse struct {
	Month   string `json:"month"`
	Created int    `json:"created"`
	Skipped int    `json:"skipped"`
	NoFees  int    `json:"no_fees"`
}

type dueTotalsResponse struct {
	Invoices       int64 `json:"invoices"`
	TotalPoisha    int64 `json:"total_poisha"`
	DiscountPoisha int64 `json:"discount_poisha"`
	PaidPoisha     int64 `json:"paid_poisha"`
	DuePoisha      int64 `json:"due_poisha"`
}

type dueListResponse struct {
	Data   []InvoiceResponse `json:"data"`
	Meta   httpx.PageMeta    `json:"meta"`
	Totals dueTotalsResponse `json:"totals"`
}

type collectionDayResponse struct {
	Date         httpx.Date `json:"date"`
	Count        int        `json:"count"`
	AmountPoisha int64      `json:"amount_poisha"`
}

type collectionResponse struct {
	From         httpx.Date              `json:"from"`
	To           httpx.Date              `json:"to"`
	Count        int                     `json:"count"`
	AmountPoisha int64                   `json:"amount_poisha"`
	ByMethod     map[string]int64        `json:"by_method"`
	ByDay        []collectionDayResponse `json:"by_day"`
	Payments     []paymentResponse       `json:"payments"`
}

type statementResponse struct {
	Student        studentResponse   `json:"student"`
	BilledPoisha   int64             `json:"billed_poisha"`
	DiscountPoisha int64             `json:"discount_poisha"`
	PaidPoisha     int64             `json:"paid_poisha"`
	DuePoisha      int64             `json:"due_poisha"`
	Invoices       []InvoiceResponse `json:"invoices"`
}

type listResponse[T any] struct {
	Data []T `json:"data"`
}

func mapSlice[T, U any](in []T, f func(T) U) []U {
	out := make([]U, len(in))
	for i, v := range in {
		out[i] = f(v)
	}
	return out
}
