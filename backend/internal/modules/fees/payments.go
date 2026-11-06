package fees

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees/feesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/money"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

var validMethods = map[string]bool{MethodCash: true, MethodBank: true}

// CollectPayment records money received against an invoice and issues a
// receipt number. Partial payments are fine; paying more than is due is not.
// The invoice row is locked (FOR UPDATE) so two cashiers taking money for
// the same invoice at once can't overpay it. Audited (CLAUDE.md rule 7).
func (s *service) CollectPayment(ctx context.Context, in PaymentInput) (Payment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Payment{}, err
	}
	d := map[string]any{}
	if in.AmountPoisha <= 0 {
		d["amount_poisha"] = "must be more than 0"
	}
	if in.Method == "" {
		in.Method = MethodCash
	}
	if !validMethods[in.Method] {
		d["method"] = "must be one of: cash bank (online payments come later)"
	}
	if len(d) > 0 {
		return Payment{}, errInvalid(d)
	}

	var receiver *uuid.UUID
	if p := auth.FromContext(ctx); p != nil {
		receiver = &p.UserID
	}
	var paymentID uuid.UUID
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		inv, err := q.GetInvoiceForUpdate(ctx, feesdb.GetInvoiceForUpdateParams{ID: in.InvoiceID, SchoolID: sid})
		if isNotFound(err) {
			return ErrInvoiceNotFound
		}
		if err != nil {
			return wrap("lock invoice", err)
		}
		due := inv.TotalPoisha - inv.DiscountPoisha - inv.PaidPoisha
		if inv.Status == StatusCancelled || due <= 0 {
			return ErrInvoiceClosed
		}
		if in.AmountPoisha > due {
			return errInvalid(map[string]any{"amount_poisha": fmt.Sprintf("more than the due amount (৳%s)", money.FormatTaka(due))})
		}

		now := s.now()
		no, err := s.nextNumber(ctx, q, sid, "receipt", now.In(dhaka))
		if err != nil {
			return err
		}
		id, err := uuid.NewV7()
		if err != nil {
			return err
		}
		pay, err := q.InsertPayment(ctx, feesdb.InsertPaymentParams{
			ID: id, SchoolID: sid, ReceiptNo: no, InvoiceID: inv.ID, EnrollmentID: inv.EnrollmentID,
			AmountPoisha: in.AmountPoisha, Method: in.Method, Reference: strings.TrimSpace(in.Reference),
			Notes: strings.TrimSpace(in.Notes), PaidAt: now, ReceivedBy: receiver,
		})
		if err != nil {
			return wrap("insert payment", err)
		}
		paid := inv.PaidPoisha + in.AmountPoisha
		status := statusFor(inv.TotalPoisha, inv.DiscountPoisha, paid, false)
		if _, err := q.UpdateInvoiceMoney(ctx, feesdb.UpdateInvoiceMoneyParams{
			ID: inv.ID, SchoolID: sid, DiscountPoisha: inv.DiscountPoisha, PaidPoisha: paid, Status: status,
		}); err != nil {
			return wrap("update invoice", err)
		}
		paymentID = pay.ID
		return audit.Record(ctx, tx, audit.Entry{Action: "payment.create", Entity: "payment", EntityID: &pay.ID,
			After: map[string]any{"receipt_no": no, "invoice_no": inv.InvoiceNo, "amount_poisha": in.AmountPoisha,
				"method": in.Method, "invoice_status": status}})
	})
	if err != nil {
		return Payment{}, err
	}
	return s.GetPayment(ctx, paymentID)
}

func (s *service) GetPayment(ctx context.Context, id uuid.UUID) (Payment, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Payment{}, err
	}
	p, err := s.repo.q.GetPayment(ctx, feesdb.GetPaymentParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Payment{}, ErrPaymentNotFound
	}
	if err != nil {
		return Payment{}, wrap("get payment", err)
	}
	inv, err := s.repo.q.GetInvoice(ctx, feesdb.GetInvoiceParams{ID: p.InvoiceID, SchoolID: sid})
	if err != nil {
		return Payment{}, wrap("get invoice", err)
	}
	info, err := s.students.DescribeEnrollments(ctx, []uuid.UUID{p.EnrollmentID})
	if err != nil {
		return Payment{}, err
	}
	return toPayment(p, inv.InvoiceNo, toStudent(p.EnrollmentID, info)), nil
}

// ---------------------------------------------------------------- reports

// DueList lists unpaid and partly paid invoices (a month and/or class or
// section) with totals.
func (s *service) DueList(ctx context.Context, f InvoiceFilter, p httpx.Page) ([]Invoice, int64, DueTotals, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, DueTotals{}, err
	}
	f.OnlyDue, f.Status = true, ""
	items, total, err := s.ListInvoices(ctx, f, p)
	if err != nil {
		return nil, 0, DueTotals{}, err
	}
	var period *time.Time
	if f.Month != nil {
		m := firstOfMonth(*f.Month)
		period = &m
	}
	sum, err := s.repo.q.SumDues(ctx, feesdb.SumDuesParams{
		SchoolID: sid, Period: period, ClassID: f.ClassID, SectionID: f.SectionID, EnrollmentID: f.EnrollmentID,
	})
	if err != nil {
		return nil, 0, DueTotals{}, wrap("sum dues", err)
	}
	totals := DueTotals{Invoices: sum.Invoices, TotalPoisha: sum.Total, DiscountPoisha: sum.Discount, PaidPoisha: sum.Paid,
		DuePoisha: sum.Total - sum.Discount - sum.Paid}
	return items, total, totals, nil
}

func (s *service) MonthSummary(ctx context.Context, month time.Time) (DueTotals, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return DueTotals{}, err
	}
	sum, err := s.repo.q.SumMonth(ctx, feesdb.SumMonthParams{SchoolID: sid, Period: firstOfMonth(month)})
	if err != nil {
		return DueTotals{}, wrap("sum month", err)
	}
	return DueTotals{Invoices: sum.Invoices, TotalPoisha: sum.Total, DiscountPoisha: sum.Discount, PaidPoisha: sum.Paid,
		DuePoisha: sum.Total - sum.Discount - sum.Paid}, nil
}

// CollectionReport sums payments received from `from` to `to` (inclusive,
// Asia/Dhaka calendar days), by day and by method, with every receipt.
func (s *service) CollectionReport(ctx context.Context, from, to time.Time) (CollectionReport, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return CollectionReport{}, err
	}
	from, to = dateOnly(from), dateOnly(to)
	if to.Before(from) {
		return CollectionReport{}, errInvalid(map[string]any{"to": "must not be before from"})
	}
	if to.Sub(from) > 366*24*time.Hour {
		return CollectionReport{}, errInvalid(map[string]any{"to": "range can be at most one year"})
	}
	// Dhaka midnight boundaries as instants.
	start := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, dhaka)
	end := time.Date(to.Year(), to.Month(), to.Day(), 0, 0, 0, 0, dhaka).AddDate(0, 0, 1)
	rows, err := s.repo.q.ListPaymentsBetween(ctx, feesdb.ListPaymentsBetweenParams{SchoolID: sid, FromTs: start, ToTs: end})
	if err != nil {
		return CollectionReport{}, wrap("list payments", err)
	}

	ids := make([]uuid.UUID, len(rows))
	invoiceIDs := map[uuid.UUID]bool{}
	for i, r := range rows {
		ids[i] = r.EnrollmentID
		invoiceIDs[r.InvoiceID] = true
	}
	info, err := s.students.DescribeEnrollments(ctx, ids)
	if err != nil {
		return CollectionReport{}, err
	}
	invoiceNos := map[uuid.UUID]string{}
	for id := range invoiceIDs {
		if inv, err := s.repo.q.GetInvoice(ctx, feesdb.GetInvoiceParams{ID: id, SchoolID: sid}); err == nil {
			invoiceNos[id] = inv.InvoiceNo
		}
	}

	rep := CollectionReport{From: from, To: to, ByMethod: map[string]int64{}, Payments: make([]Payment, len(rows))}
	byDay := map[time.Time]*CollectionDay{}
	var days []time.Time
	for i, r := range rows {
		rep.Payments[i] = toPayment(r, invoiceNos[r.InvoiceID], toStudent(r.EnrollmentID, info))
		rep.Count++
		rep.AmountPoisha += r.AmountPoisha
		rep.ByMethod[r.Method] += r.AmountPoisha
		d := dateOnly(r.PaidAt.In(dhaka))
		if byDay[d] == nil {
			byDay[d] = &CollectionDay{Date: d}
			days = append(days, d) // rows are ordered by paid_at, so days are too
		}
		byDay[d].Count++
		byDay[d].AmountPoisha += r.AmountPoisha
	}
	for _, d := range days {
		rep.ByDay = append(rep.ByDay, *byDay[d])
	}
	if rep.ByDay == nil {
		rep.ByDay = []CollectionDay{}
	}
	return rep, nil
}

// Statement is every invoice of one enrollment with running totals.
func (s *service) Statement(ctx context.Context, enrollmentID uuid.UUID) (Statement, error) {
	invoices, _, err := s.ListInvoices(ctx, InvoiceFilter{EnrollmentID: &enrollmentID}, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return Statement{}, err
	}
	info, err := s.students.DescribeEnrollments(ctx, []uuid.UUID{enrollmentID})
	if err != nil {
		return Statement{}, err
	}
	if _, ok := info[enrollmentID]; !ok {
		return Statement{}, httpx.NewError(404, "enrollment_not_found", "enrollment not found")
	}
	if err := s.attachDetails(ctx, invoices); err != nil {
		return Statement{}, err
	}
	st := Statement{Student: toStudent(enrollmentID, info), Invoices: invoices}
	for _, inv := range invoices {
		if inv.Status == StatusCancelled {
			continue
		}
		st.BilledPoisha += inv.TotalPoisha
		st.DiscountPoisha += inv.DiscountPoisha
		st.PaidPoisha += inv.PaidPoisha
	}
	st.DuePoisha = st.BilledPoisha - st.DiscountPoisha - st.PaidPoisha
	return st, nil
}

func toPayment(p feesdb.Payment, invoiceNo string, st Student) Payment {
	return Payment{
		ID: p.ID, ReceiptNo: p.ReceiptNo, InvoiceID: p.InvoiceID, InvoiceNo: invoiceNo, Student: st,
		AmountPoisha: p.AmountPoisha, Method: p.Method, Reference: p.Reference, Notes: p.Notes,
		PaidAt: p.PaidAt, ReceivedBy: p.ReceivedBy,
	}
}

// attachDetails fills in the lines and payments of listed invoices (lists
// leave them out) with two queries in total, not two per invoice.
func (s *service) attachDetails(ctx context.Context, invoices []Invoice) error {
	if len(invoices) == 0 {
		return nil
	}
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return err
	}
	ids := make([]uuid.UUID, len(invoices))
	at := make(map[uuid.UUID]int, len(invoices)) // invoice id -> index in invoices
	for i, inv := range invoices {
		ids[i], at[inv.ID] = inv.ID, i
	}
	items, err := s.repo.q.ListItemsForInvoices(ctx, feesdb.ListItemsForInvoicesParams{SchoolID: sid, InvoiceIds: ids})
	if err != nil {
		return wrap("list items", err)
	}
	for _, it := range items {
		inv := &invoices[at[it.InvoiceID]]
		inv.Items = append(inv.Items, InvoiceItem{FeeHeadID: it.FeeHeadID, Description: it.Description, AmountPoisha: it.AmountPoisha})
	}
	pays, err := s.repo.q.ListPaymentsForInvoices(ctx, feesdb.ListPaymentsForInvoicesParams{SchoolID: sid, InvoiceIds: ids})
	if err != nil {
		return wrap("list payments", err)
	}
	for _, p := range pays {
		inv := &invoices[at[p.InvoiceID]]
		inv.Payments = append(inv.Payments, toPayment(p, inv.InvoiceNo, inv.Student))
	}
	return nil
}
