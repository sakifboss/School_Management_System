package fees

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees/feesdb"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/audit"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// GenerateInvoices creates one invoice per active student for the month.
//
// It is safe to run again and again (a "job" can call it every month, and a
// person can press the button twice):
//   - students who already have an invoice for the month are skipped;
//   - the (enrollment, month) unique index plus ON CONFLICT DO NOTHING means
//     even two runs at the same moment can't double-bill anyone;
//   - a yearly head is billed only if no earlier invoice of the enrollment
//     already contains it.
func (s *service) GenerateInvoices(ctx context.Context, in GenerateInput) (GenerateResult, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return GenerateResult{}, err
	}
	period := firstOfMonth(in.Month)
	dueDay := in.DueDay
	if dueDay == 0 {
		dueDay = 10
	}
	if dueDay < 1 || dueDay > 28 {
		return GenerateResult{}, errInvalid(map[string]any{"due_day": "must be between 1 and 28"})
	}
	year, err := s.academics.GetActiveAcademicYear(ctx)
	if err != nil {
		return GenerateResult{}, err
	}
	if period.Before(firstOfMonth(year.StartDate)) || period.After(year.EndDate) {
		return GenerateResult{}, errInvalid(map[string]any{"month": "must be inside the active academic year"})
	}

	structures, err := s.repo.q.ListFeeStructures(ctx, feesdb.ListFeeStructuresParams{SchoolID: sid, AcademicYearID: year.ID, ClassID: in.ClassID})
	if err != nil {
		return GenerateResult{}, wrap("list fee structures", err)
	}
	byClass := map[uuid.UUID][]feesdb.FeeStructure{}
	for _, st := range structures {
		byClass[st.ClassID] = append(byClass[st.ClassID], st)
	}
	heads, err := s.headNames(ctx, sid)
	if err != nil {
		return GenerateResult{}, err
	}
	classes, _, err := s.academics.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return GenerateResult{}, err
	}

	// Gather everything to bill first (cross-module reads happen outside the
	// transaction), then write it all in one transaction.
	type bill struct {
		e     students.RosterEntry
		class uuid.UUID
		sec   uuid.UUID
		items []feesdb.FeeStructure
	}
	var bills []bill
	res := GenerateResult{Period: period}
	for _, c := range classes {
		if in.ClassID != nil && c.ID != *in.ClassID {
			continue
		}
		cls := byClass[c.ID]
		var yearlyHeads []uuid.UUID
		for _, st := range cls {
			if st.Frequency == Yearly {
				yearlyHeads = append(yearlyHeads, st.FeeHeadID)
			}
		}
		for _, sec := range c.Sections {
			roster, err := s.students.ListRoster(ctx, sec.ID, year.ID)
			if err != nil {
				return GenerateResult{}, err
			}
			if len(roster) == 0 {
				continue
			}
			if len(cls) == 0 {
				res.NoFees += len(roster)
				continue
			}
			ids := make([]uuid.UUID, len(roster))
			for i, r := range roster {
				ids[i] = r.EnrollmentID
			}
			invoiced, err := s.repo.q.ListInvoicedEnrollments(ctx, feesdb.ListInvoicedEnrollmentsParams{SchoolID: sid, Period: period, EnrollmentIds: ids})
			if err != nil {
				return GenerateResult{}, wrap("list invoiced", err)
			}
			done := make(map[uuid.UUID]bool, len(invoiced))
			for _, id := range invoiced {
				done[id] = true
			}
			billedYearly := map[uuid.UUID]map[uuid.UUID]bool{}
			if len(yearlyHeads) > 0 {
				rows, err := s.repo.q.ListBilledYearlyHeads(ctx, feesdb.ListBilledYearlyHeadsParams{SchoolID: sid, EnrollmentIds: ids, HeadIds: yearlyHeads})
				if err != nil {
					return GenerateResult{}, wrap("list billed yearly heads", err)
				}
				for _, r := range rows {
					if billedYearly[r.EnrollmentID] == nil {
						billedYearly[r.EnrollmentID] = map[uuid.UUID]bool{}
					}
					billedYearly[r.EnrollmentID][r.FeeHeadID] = true
				}
			}
			for _, e := range roster {
				if done[e.EnrollmentID] {
					res.Skipped++
					continue
				}
				var items []feesdb.FeeStructure
				for _, st := range cls {
					if st.Frequency == Yearly && billedYearly[e.EnrollmentID][st.FeeHeadID] {
						continue
					}
					items = append(items, st)
				}
				if len(items) == 0 {
					res.NoFees++
					continue
				}
				bills = append(bills, bill{e: e, class: c.ID, sec: sec.ID, items: items})
			}
		}
	}

	issue := s.Today()
	due := period.AddDate(0, 0, dueDay-1)
	monthLabel := period.Format("January 2006")
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		for _, b := range bills {
			var total int64
			for _, it := range b.items {
				total += it.AmountPoisha
			}
			no, err := s.nextNumber(ctx, q, sid, "invoice", period)
			if err != nil {
				return err
			}
			id, err := uuid.NewV7()
			if err != nil {
				return err
			}
			inv, err := q.InsertInvoice(ctx, feesdb.InsertInvoiceParams{
				ID: id, SchoolID: sid, InvoiceNo: no, EnrollmentID: b.e.EnrollmentID, AcademicYearID: year.ID,
				ClassID: b.class, SectionID: b.sec, Period: period, IssueDate: issue, DueDate: due, TotalPoisha: total,
			})
			if isNotFound(err) {
				res.Skipped++ // created by a parallel run a moment ago
				continue
			}
			if err != nil {
				return wrap("insert invoice", err)
			}
			for _, it := range b.items {
				itemID, err := uuid.NewV7()
				if err != nil {
					return err
				}
				desc := heads[it.FeeHeadID]
				if it.Frequency == Monthly {
					desc += " (" + monthLabel + ")"
				}
				if err := q.InsertInvoiceItem(ctx, feesdb.InsertInvoiceItemParams{
					ID: itemID, SchoolID: sid, InvoiceID: inv.ID, FeeHeadID: it.FeeHeadID, Description: desc, AmountPoisha: it.AmountPoisha,
				}); err != nil {
					return wrap("insert invoice item", err)
				}
			}
			res.Created++
		}
		if res.Created == 0 {
			return nil
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "invoices.generate", Entity: "invoice",
			After: map[string]any{"period": period.Format("2006-01"), "created": res.Created, "skipped": res.Skipped, "class_id": in.ClassID}})
	})
	if err != nil {
		return GenerateResult{}, err
	}
	return res, nil
}

// nextNumber returns "INV-202603-0001" (per-year sequence, month in the
// prefix) or "RCP-2026-000001".
func (s *service) nextNumber(ctx context.Context, q *feesdb.Queries, sid uuid.UUID, kind string, at time.Time) (string, error) {
	n, err := q.NextFeeNumber(ctx, feesdb.NextFeeNumberParams{SchoolID: sid, Kind: kind, Year: int32(at.Year())})
	if err != nil {
		return "", wrap("next "+kind+" number", err)
	}
	if kind == "invoice" {
		return fmt.Sprintf("INV-%s-%04d", at.Format("200601"), n), nil
	}
	return fmt.Sprintf("RCP-%d-%06d", at.Year(), n), nil
}

// --------------------------------------------------------------- reading

func (s *service) ListInvoices(ctx context.Context, f InvoiceFilter, p httpx.Page) ([]Invoice, int64, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return nil, 0, err
	}
	var period *time.Time
	if f.Month != nil {
		m := firstOfMonth(*f.Month)
		period = &m
	}
	rows, err := s.repo.q.ListInvoices(ctx, feesdb.ListInvoicesParams{
		SchoolID: sid, Period: period, ClassID: f.ClassID, SectionID: f.SectionID, EnrollmentID: f.EnrollmentID,
		Status: f.Status, OnlyDue: f.OnlyDue, Lim: p.Limit(), Off: p.Offset(),
	})
	if err != nil {
		return nil, 0, wrap("list invoices", err)
	}
	total, err := s.repo.q.CountInvoices(ctx, feesdb.CountInvoicesParams{
		SchoolID: sid, Period: period, ClassID: f.ClassID, SectionID: f.SectionID, EnrollmentID: f.EnrollmentID,
		Status: f.Status, OnlyDue: f.OnlyDue,
	})
	if err != nil {
		return nil, 0, wrap("count invoices", err)
	}
	out, err := s.describeInvoices(ctx, rows)
	return out, total, err
}

func (s *service) describeInvoices(ctx context.Context, rows []feesdb.Invoice) ([]Invoice, error) {
	ids := make([]uuid.UUID, len(rows))
	for i, r := range rows {
		ids[i] = r.EnrollmentID
	}
	info, err := s.students.DescribeEnrollments(ctx, ids)
	if err != nil {
		return nil, err
	}
	out := make([]Invoice, len(rows))
	for i, r := range rows {
		out[i] = toInvoice(r, toStudent(r.EnrollmentID, info))
	}
	return out, nil
}

func (s *service) GetInvoice(ctx context.Context, id uuid.UUID) (Invoice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Invoice{}, err
	}
	r, err := s.repo.q.GetInvoice(ctx, feesdb.GetInvoiceParams{ID: id, SchoolID: sid})
	if isNotFound(err) {
		return Invoice{}, ErrInvoiceNotFound
	}
	if err != nil {
		return Invoice{}, wrap("get invoice", err)
	}
	list, err := s.describeInvoices(ctx, []feesdb.Invoice{r})
	if err != nil {
		return Invoice{}, err
	}
	inv := list[0]
	items, err := s.repo.q.ListInvoiceItems(ctx, feesdb.ListInvoiceItemsParams{InvoiceID: id, SchoolID: sid})
	if err != nil {
		return Invoice{}, wrap("list items", err)
	}
	for _, it := range items {
		inv.Items = append(inv.Items, InvoiceItem{FeeHeadID: it.FeeHeadID, Description: it.Description, AmountPoisha: it.AmountPoisha})
	}
	pays, err := s.repo.q.ListInvoicePayments(ctx, feesdb.ListInvoicePaymentsParams{InvoiceID: id, SchoolID: sid})
	if err != nil {
		return Invoice{}, wrap("list payments", err)
	}
	for _, p := range pays {
		inv.Payments = append(inv.Payments, toPayment(p, inv.InvoiceNo, inv.Student))
	}
	return inv, nil
}

// ---------------------------------------------------- discount and cancel

// SetDiscount sets the invoice's total discount (waiver) to amountPoisha.
// It's an absolute value, not "add this much", so repeating the request is
// harmless. Discount + paid may not exceed the total. Audited with reason.
func (s *service) SetDiscount(ctx context.Context, id uuid.UUID, amountPoisha int64, reason string) (Invoice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Invoice{}, err
	}
	reason = strings.TrimSpace(reason)
	if len(reason) < 3 {
		return Invoice{}, errInvalid(map[string]any{"reason": "explain the discount (at least 3 characters)"})
	}
	if amountPoisha < 0 {
		return Invoice{}, errInvalid(map[string]any{"amount_poisha": "must be 0 or more"})
	}
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		inv, err := q.GetInvoiceForUpdate(ctx, feesdb.GetInvoiceForUpdateParams{ID: id, SchoolID: sid})
		if isNotFound(err) {
			return ErrInvoiceNotFound
		}
		if err != nil {
			return wrap("lock invoice", err)
		}
		if inv.Status == StatusCancelled {
			return ErrInvoiceClosed
		}
		if amountPoisha+inv.PaidPoisha > inv.TotalPoisha {
			return errInvalid(map[string]any{"amount_poisha": fmt.Sprintf("discount + paid can't exceed the total (max %d)", inv.TotalPoisha-inv.PaidPoisha)})
		}
		status := statusFor(inv.TotalPoisha, amountPoisha, inv.PaidPoisha, false)
		if _, err := q.UpdateInvoiceMoney(ctx, feesdb.UpdateInvoiceMoneyParams{
			ID: id, SchoolID: sid, DiscountPoisha: amountPoisha, PaidPoisha: inv.PaidPoisha, Status: status,
		}); err != nil {
			return wrap("update invoice", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "invoice.discount", Entity: "invoice", EntityID: &id,
			Before: map[string]any{"discount_poisha": inv.DiscountPoisha, "status": inv.Status},
			After:  map[string]any{"discount_poisha": amountPoisha, "status": status, "reason": reason}})
	})
	if err != nil {
		return Invoice{}, err
	}
	return s.GetInvoice(ctx, id)
}

// CancelInvoice voids an invoice that has no payments (e.g. billed by
// mistake). Audited with reason.
func (s *service) CancelInvoice(ctx context.Context, id uuid.UUID, reason string) (Invoice, error) {
	sid, err := tenant.SchoolID(ctx)
	if err != nil {
		return Invoice{}, err
	}
	reason = strings.TrimSpace(reason)
	if len(reason) < 3 {
		return Invoice{}, errInvalid(map[string]any{"reason": "explain the cancellation (at least 3 characters)"})
	}
	err = s.repo.inTx(ctx, func(q *feesdb.Queries, tx pgx.Tx) error {
		inv, err := q.GetInvoiceForUpdate(ctx, feesdb.GetInvoiceForUpdateParams{ID: id, SchoolID: sid})
		if isNotFound(err) {
			return ErrInvoiceNotFound
		}
		if err != nil {
			return wrap("lock invoice", err)
		}
		if inv.Status == StatusCancelled {
			return ErrInvoiceClosed
		}
		if inv.PaidPoisha > 0 {
			return ErrHasPayments
		}
		if _, err := q.UpdateInvoiceMoney(ctx, feesdb.UpdateInvoiceMoneyParams{
			ID: id, SchoolID: sid, DiscountPoisha: inv.DiscountPoisha, PaidPoisha: 0, Status: StatusCancelled,
		}); err != nil {
			return wrap("cancel invoice", err)
		}
		return audit.Record(ctx, tx, audit.Entry{Action: "invoice.cancel", Entity: "invoice", EntityID: &id,
			Before: map[string]any{"status": inv.Status, "total_poisha": inv.TotalPoisha},
			After:  map[string]any{"status": StatusCancelled, "reason": reason}})
	})
	if err != nil {
		return Invoice{}, err
	}
	return s.GetInvoice(ctx, id)
}

// --------------------------------------------------------------- mapping

func toStudent(enrollmentID uuid.UUID, info map[uuid.UUID]students.EnrollmentInfo) Student {
	i := info[enrollmentID]
	return Student{
		EnrollmentID: enrollmentID, StudentCode: i.StudentCode, FullName: i.FullName, FullNameBn: i.FullNameBn,
		ClassName: i.ClassName, SectionName: i.SectionName, Roll: i.Roll,
	}
}

func toInvoice(r feesdb.Invoice, st Student) Invoice {
	return Invoice{
		ID: r.ID, InvoiceNo: r.InvoiceNo, Student: st, AcademicYearID: r.AcademicYearID, ClassID: r.ClassID,
		SectionID: r.SectionID, Period: r.Period, IssueDate: r.IssueDate, DueDate: r.DueDate,
		TotalPoisha: r.TotalPoisha, DiscountPoisha: r.DiscountPoisha, PaidPoisha: r.PaidPoisha, Status: r.Status,
		Items: []InvoiceItem{}, Payments: []Payment{}, CreatedAt: r.CreatedAt,
	}
}
