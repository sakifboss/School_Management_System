package fees

import (
	"bytes"
	"context"
	"embed"
	"fmt"
	"html/template"
	"io"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/platform/money"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
)

//go:embed templates/receipt.html
var templateFS embed.FS

var receiptTmpl = template.Must(template.New("receipt.html").Funcs(template.FuncMap{
	"taka": money.FormatTaka,
	"date": func(t interface{ Format(string) string }) string { return t.Format("02 Jan 2006") },
}).ParseFS(templateFS, "templates/receipt.html"))

// ReceiptHTML renders a money receipt page. "Paid so far" and "Due" are as
// of THIS payment (payments up to and including it), so reprinting an old
// receipt later shows the same numbers it showed on the day. Receipt numbers
// are sequential per school and year, so they break ties on equal times.
func ReceiptHTML(school SchoolInfo, pay Payment, inv Invoice) (string, error) {
	var paidSoFar int64
	for _, p := range inv.Payments {
		if p.PaidAt.Before(pay.PaidAt) || (p.PaidAt.Equal(pay.PaidAt) && p.ReceiptNo <= pay.ReceiptNo) {
			paidSoFar += p.AmountPoisha
		}
	}
	var buf bytes.Buffer
	err := receiptTmpl.Execute(&buf, struct {
		School    SchoolInfo
		Payment   Payment
		Invoice   Invoice
		PaidSoFar int64
		Due       int64
		FontURL   template.URL
	}{school, pay, inv, paidSoFar, inv.TotalPoisha - inv.DiscountPoisha - paidSoFar, template.URL(pdf.BanglaFontDataURL())}) //nolint:gosec // G203: embedded font we ship
	if err != nil {
		return "", fmt.Errorf("render receipt html: %w", err)
	}
	return buf.String(), nil
}

// ReceiptPDF renders the money receipt for a payment.
func (s *service) ReceiptPDF(ctx context.Context, paymentID uuid.UUID) (string, io.Reader, error) {
	if s.pdf == nil {
		return "", nil, ErrPDFUnavailable
	}
	pay, err := s.GetPayment(ctx, paymentID)
	if err != nil {
		return "", nil, err
	}
	inv, err := s.GetInvoice(ctx, pay.InvoiceID)
	if err != nil {
		return "", nil, err
	}
	var school SchoolInfo
	if s.schools != nil {
		if school, err = s.schools.CurrentSchool(ctx); err != nil {
			return "", nil, err
		}
	}
	html, err := ReceiptHTML(school, pay, inv)
	if err != nil {
		return "", nil, err
	}
	b, err := s.pdf.RenderPDF(ctx, html)
	if err != nil {
		return "", nil, err
	}
	return "receipt-" + pay.ReceiptNo + ".pdf", bytes.NewReader(b), nil
}
