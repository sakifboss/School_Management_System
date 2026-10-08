package main

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/tenant"
)

// Monthly tuition by class level, in taka.
var demoTuition = map[int]int64{6: 1200, 7: 1300, 8: 1400, 9: 1600, 10: 1800}

// seedFees creates fee heads, structures for Classes 6-10, invoices for the
// previous and current month, and a few payments (one full, one partial) so
// the due list, collection report and receipts have data.
func seedFees(ctx context.Context, ac academics.Service, fs fees.Service, schoolID uuid.UUID, log *slog.Logger) error {
	ctx = tenant.WithSchoolID(ctx, schoolID)
	heads, err := fs.ListFeeHeads(ctx)
	if err != nil {
		return err
	}
	if len(heads) > 0 {
		log.Info("fees exist, skipped", "fee_heads", len(heads))
		return nil
	}

	mk := func(name, bn string) (uuid.UUID, error) {
		h, err := fs.CreateFeeHead(ctx, fees.FeeHeadInput{Name: name, NameBn: bn})
		return h.ID, err
	}
	tuition, err := mk("Tuition Fee", "বেতন")
	if err != nil {
		return err
	}
	session, err := mk("Session Fee", "সেশন ফি")
	if err != nil {
		return err
	}
	if _, err := mk("Exam Fee", "পরীক্ষা ফি"); err != nil {
		return err
	}

	classes, _, err := ac.ListClasses(ctx, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	for _, c := range classes {
		amount, ok := demoTuition[c.NumericLevel]
		if !ok {
			continue
		}
		if _, err := fs.CreateFeeStructure(ctx, fees.FeeStructureInput{ClassID: c.ID, FeeHeadID: tuition, AmountPoisha: amount * 100, Frequency: fees.Monthly}); err != nil {
			return fmt.Errorf("tuition for %s: %w", c.Name, err)
		}
		if _, err := fs.CreateFeeStructure(ctx, fees.FeeStructureInput{ClassID: c.ID, FeeHeadID: session, AmountPoisha: 3000 * 100, Frequency: fees.Yearly}); err != nil {
			return fmt.Errorf("session fee for %s: %w", c.Name, err)
		}
	}

	// Last month and this month (skipping a month that is outside the year).
	today := fs.Today()
	for _, m := range []time.Time{today.AddDate(0, -1, 0), today} {
		res, err := fs.GenerateInvoices(ctx, fees.GenerateInput{Month: m})
		if err != nil {
			log.Warn("invoice generation skipped", "month", m.Format("2006-01"), "err", err)
			continue
		}
		log.Info("invoices generated", "month", res.Period.Format("2006-01"), "created", res.Created)
	}

	// Pay last month's invoices of roll 1 (full) and roll 2 (partial).
	last := today.AddDate(0, -1, 0)
	invoices, _, err := fs.ListInvoices(ctx, fees.InvoiceFilter{Month: &last}, httpx.Page{Page: 1, PageSize: httpx.MaxPageSize})
	if err != nil {
		return err
	}
	paid := 0
	for _, inv := range invoices {
		var amount int64
		switch inv.Student.Roll {
		case 1:
			amount = inv.DuePoisha()
		case 2:
			amount = inv.DuePoisha() / 2
		default:
			continue
		}
		if amount <= 0 {
			continue
		}
		if _, err := fs.CollectPayment(ctx, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: amount, Method: fees.MethodCash}); err != nil {
			return fmt.Errorf("pay %s: %w", inv.InvoiceNo, err)
		}
		paid++
	}
	log.Info("fees seeded", "payments", paid)
	return nil
}
