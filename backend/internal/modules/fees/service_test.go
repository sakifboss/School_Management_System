package fees_test

import (
	"context"
	"io"
	"log/slog"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"

	"github.com/sakifboss/School_Management_System/backend/internal/modules/academics"
	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/students"
	pauth "github.com/sakifboss/School_Management_System/backend/internal/platform/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/httpx"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/pdf"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/storage"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

// Tests run "on" 15 March 2026, 11:00 in Dhaka.
var now = time.Date(2026, 3, 15, 11, 0, 0, 0, time.FixedZone("BDT", 6*3600))

const taka = 100 // poisha per taka

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func errCode(t *testing.T, err error) string {
	t.Helper()
	require.Error(t, err)
	return httpx.AsAppError(err).Code
}

func details(err error) map[string]any { return httpx.AsAppError(err).Details }

type env struct {
	pool *pgxpool.Pool
	auth authmod.Service
	ac   academics.Service
	st   students.Service
	fs   fees.Service
}

func newEnv(t *testing.T) *env {
	t.Helper()
	pool, _ := testutil.Postgres(t)
	discard := slog.New(slog.NewTextHandler(io.Discard, nil))
	tokens, err := pauth.NewTokenIssuer("fees-test-secret-at-least-32-characters!", 15*time.Minute)
	require.NoError(t, err)
	e := &env{pool: pool}
	e.auth = authmod.NewService(authmod.Deps{
		Pool: pool, Hasher: pauth.NewPasswordHasher(bcrypt.MinCost), Tokens: tokens,
		Notifier: authmod.ConsoleNotifier{Log: discard}, Config: authmod.Config{RefreshTTL: time.Hour, ResetTTL: time.Hour}, Logger: discard,
	})
	store, err := storage.NewLocal(t.TempDir())
	require.NoError(t, err)
	e.ac = academics.NewService(pool)
	e.st = students.NewService(pool, e.ac, store)
	var renderer fees.PDFRenderer
	if url := os.Getenv("CHROME_URL"); url != "" {
		renderer = pdf.NewChrome(url)
	}
	e.fs = fees.NewService(fees.Deps{
		Pool: pool, Academics: e.ac, Students: e.st, PDF: renderer, Now: func() time.Time { return now },
		Schools: fees.SchoolsFunc(func(context.Context) (fees.SchoolInfo, error) {
			return fees.SchoolInfo{Name: "ঢাকা মডেল স্কুল · Dhaka Model School"}, nil
		}),
	})
	return e
}

// school: 2026; Class 6 (A: Asif, Bina; B: Chotu) with Tuition 1,500/month
// and Admission 5,000/year; Class 7 (A: Dipu) with no fee structure.
type school struct {
	id                 uuid.UUID
	ctx                context.Context
	admin              context.Context
	adminID            uuid.UUID
	c6, c7             uuid.UUID
	sixA, sixB         uuid.UUID
	asif, bina, chotu  uuid.UUID // enrollment ids
	tuition, admission uuid.UUID // fee head ids
}

func (e *env) newSchool(t *testing.T) school {
	t.Helper()
	sid := testutil.CreateSchool(t, e.pool, "fe"+uuid.NewString()[:8])
	ctx := testutil.SchoolCtx(sid)
	y, err := e.ac.CreateAcademicYear(ctx, academics.AcademicYearInput{Name: "2026", StartDate: day("2026-01-01"), EndDate: day("2026-12-31")})
	require.NoError(t, err)
	_, err = e.ac.ActivateAcademicYear(ctx, y.ID)
	require.NoError(t, err)

	s := school{id: sid, ctx: ctx}
	mk := func(name string, level int, sections ...string) (uuid.UUID, []uuid.UUID) {
		c, err := e.ac.CreateClass(ctx, academics.ClassInput{Name: name, NumericLevel: level})
		require.NoError(t, err)
		var ids []uuid.UUID
		for _, n := range sections {
			sec, err := e.ac.CreateSection(ctx, c.ID, academics.SectionInput{Name: n})
			require.NoError(t, err)
			ids = append(ids, sec.ID)
		}
		return c.ID, ids
	}
	var secs []uuid.UUID
	s.c6, secs = mk("Class 6", 6, "A", "B")
	s.sixA, s.sixB = secs[0], secs[1]
	var sevenA []uuid.UUID
	s.c7, sevenA = mk("Class 7", 7, "A")

	admit := func(name string, class, section uuid.UUID, roll int, phone string) uuid.UUID {
		p, err := e.st.Admit(ctx, students.AdmissionInput{
			Student:   students.StudentInput{FullName: name, Gender: "male"},
			Guardians: []students.GuardianLink{{New: &students.GuardianInput{FullName: name + " Sr", Phone: phone}, Relation: "father"}},
			Placement: students.Placement{ClassID: class, SectionID: section, Roll: roll},
		})
		require.NoError(t, err)
		return p.Enrollments[0].ID
	}
	s.asif = admit("Asif", s.c6, s.sixA, 1, "01711000001")
	s.bina = admit("Bina", s.c6, s.sixA, 2, "01711000002")
	s.chotu = admit("Chotu", s.c6, s.sixB, 1, "01711000003")
	admit("Dipu", s.c7, sevenA[0], 1, "01711000004")

	adm, err := e.auth.CreateUser(ctx, authmod.CreateUserInput{SchoolID: &sid, Email: "a@" + sid.String() + ".test", Password: "Admin@1234", FullName: "Admin", Roles: []string{"school_admin"}})
	require.NoError(t, err)
	s.adminID = adm.ID
	p := []string{fees.PermRead, fees.PermWrite, fees.PermPayments, fees.PermWaive}
	slices.Sort(p)
	s.admin = pauth.WithPrincipal(ctx, &pauth.Principal{UserID: adm.ID, SchoolID: &sid, Permissions: p})

	tu, err := e.fs.CreateFeeHead(s.admin, fees.FeeHeadInput{Name: "Tuition Fee", NameBn: "বেতন"})
	require.NoError(t, err)
	ad, err := e.fs.CreateFeeHead(s.admin, fees.FeeHeadInput{Name: "Admission Fee", NameBn: "ভর্তি ফি"})
	require.NoError(t, err)
	s.tuition, s.admission = tu.ID, ad.ID
	_, err = e.fs.CreateFeeStructure(s.admin, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: tu.ID, AmountPoisha: 1500 * taka, Frequency: fees.Monthly})
	require.NoError(t, err)
	_, err = e.fs.CreateFeeStructure(s.admin, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: ad.ID, AmountPoisha: 5000 * taka, Frequency: fees.Yearly})
	require.NoError(t, err)
	return s
}

func (e *env) invoiceOf(t *testing.T, s school, enrollment uuid.UUID, month string) fees.Invoice {
	t.Helper()
	m := day(month + "-01")
	list, _, err := e.fs.ListInvoices(s.admin, fees.InvoiceFilter{Month: &m, EnrollmentID: &enrollment}, httpx.Page{Page: 1, PageSize: 10})
	require.NoError(t, err)
	require.Len(t, list, 1)
	inv, err := e.fs.GetInvoice(s.admin, list[0].ID)
	require.NoError(t, err)
	return inv
}

func countAudit(t *testing.T, e *env, s school, action string) int {
	t.Helper()
	var n int
	require.NoError(t, e.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE action = $1 AND school_id = $2`, action, s.id).Scan(&n))
	return n
}

func TestFees(t *testing.T) {
	e := newEnv(t)

	t.Run("fee setup rules", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.CreateFeeHead(s.admin, fees.FeeHeadInput{Name: "Tuition Fee"})
		assert.Contains(t, details(err), "name")

		_, err = e.fs.CreateFeeStructure(s.admin, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: s.tuition, AmountPoisha: 0, Frequency: "weekly"})
		assert.Contains(t, details(err), "amount_poisha")
		assert.Contains(t, details(err), "frequency")
		_, err = e.fs.CreateFeeStructure(s.admin, fees.FeeStructureInput{ClassID: s.c6, FeeHeadID: s.tuition, AmountPoisha: 100, Frequency: fees.Monthly})
		assert.Contains(t, details(err), "fee_head_id", "already set for the class")

		assert.Equal(t, "fee_head_in_use", errCode(t, e.fs.DeleteFeeHead(s.admin, s.tuition)))

		list, err := e.fs.ListFeeStructures(s.admin, nil, &s.c6)
		require.NoError(t, err)
		require.Len(t, list, 2)
		var tuitionID uuid.UUID
		for _, fs := range list {
			if fs.FeeHeadName == "Tuition Fee" {
				tuitionID = fs.ID
				assert.Equal(t, "Class 6", fs.ClassName)
			}
		}
		up, err := e.fs.UpdateFeeStructure(s.admin, tuitionID, fees.FeeStructureInput{AmountPoisha: 1600 * taka, Frequency: fees.Monthly})
		require.NoError(t, err)
		assert.EqualValues(t, 160000, up.AmountPoisha)
		var creates, updates int
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT count(*) FILTER (WHERE action = 'create'), count(*) FILTER (WHERE action = 'update')
			 FROM audit_logs WHERE entity = 'fee_structure' AND school_id = $1`, s.id).Scan(&creates, &updates))
		assert.Equal(t, 2, creates, "both structure creates are audited")
		assert.Equal(t, 1, updates, "the amount change is audited")
	})

	t.Run("monthly generation is idempotent and bills yearly heads once", func(t *testing.T) {
		s := e.newSchool(t)
		res, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-20")})
		require.NoError(t, err)
		assert.Equal(t, day("2026-03-01"), res.Period)
		assert.Equal(t, 3, res.Created)
		assert.Equal(t, 1, res.NoFees, "Class 7 has no fee structure")

		inv := e.invoiceOf(t, s, s.asif, "2026-03")
		assert.EqualValues(t, 6500*taka, inv.TotalPoisha, "tuition + admission")
		assert.Equal(t, fees.StatusUnpaid, inv.Status)
		assert.True(t, strings.HasPrefix(inv.InvoiceNo, "INV-202603-"))
		assert.Equal(t, day("2026-03-10"), inv.DueDate)
		assert.Equal(t, day("2026-03-15"), inv.IssueDate)
		require.Len(t, inv.Items, 2)
		assert.Equal(t, "Asif", inv.Student.FullName)
		assert.Equal(t, "Class 6", inv.Student.ClassName)

		again, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		assert.Zero(t, again.Created)
		assert.Equal(t, 3, again.Skipped)

		apr, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-04-01"), ClassID: &s.c6, DueDay: 15})
		require.NoError(t, err)
		assert.Equal(t, 3, apr.Created)
		april := e.invoiceOf(t, s, s.asif, "2026-04")
		assert.EqualValues(t, 1500*taka, april.TotalPoisha, "admission is yearly: not billed again")
		assert.Equal(t, "Tuition Fee (April 2026)", april.Items[0].Description)
		assert.Equal(t, day("2026-04-15"), april.DueDate)

		_, err = e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2027-01-01")})
		assert.Contains(t, details(err), "month")
		_, err = e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-05-01"), DueDay: 31})
		assert.Contains(t, details(err), "due_day")
	})

	t.Run("parallel generation never double-bills", func(t *testing.T) {
		s := e.newSchool(t)
		var wg sync.WaitGroup
		results := make(chan fees.GenerateResult, 4)
		for range 4 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				r, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-05-01")})
				if err == nil {
					results <- r
				}
			}()
		}
		wg.Wait()
		close(results)
		created := 0
		for r := range results {
			created += r.Created
		}
		assert.Equal(t, 3, created)
		var n int
		require.NoError(t, e.pool.QueryRow(context.Background(), `SELECT count(*) FROM invoices WHERE school_id = $1 AND period = '2026-05-01'`, s.id).Scan(&n))
		assert.Equal(t, 3, n)
	})

	t.Run("payments: partial, full, overpay, closed", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		inv := e.invoiceOf(t, s, s.asif, "2026-03")

		p1, err := e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 2000 * taka})
		require.NoError(t, err)
		assert.Equal(t, "RCP-2026-000001", p1.ReceiptNo)
		assert.Equal(t, fees.MethodCash, p1.Method)
		assert.Equal(t, "Asif", p1.Student.FullName)
		assert.Equal(t, inv.InvoiceNo, p1.InvoiceNo)
		require.NotNil(t, p1.ReceivedBy)
		assert.Equal(t, s.adminID, *p1.ReceivedBy)

		inv = e.invoiceOf(t, s, s.asif, "2026-03")
		assert.Equal(t, fees.StatusPartial, inv.Status)
		assert.EqualValues(t, 4500*taka, inv.DuePoisha())

		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 4501 * taka})
		assert.Contains(t, details(err), "amount_poisha", "more than due")
		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 100, Method: "bitcoin"})
		assert.Contains(t, details(err), "method")

		p2, err := e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 4500 * taka, Method: fees.MethodBank, Reference: "DBBL-778"})
		require.NoError(t, err)
		assert.Equal(t, "RCP-2026-000002", p2.ReceiptNo)
		inv = e.invoiceOf(t, s, s.asif, "2026-03")
		assert.Equal(t, fees.StatusPaid, inv.Status)
		assert.Len(t, inv.Payments, 2)

		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 100})
		assert.Equal(t, "invoice_closed", errCode(t, err))
		assert.Equal(t, 2, countAudit(t, e, s, "payment.create"))
	})

	t.Run("concurrent payments can't overpay", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		inv := e.invoiceOf(t, s, s.bina, "2026-03")
		var wg sync.WaitGroup
		ok := make(chan bool, 3)
		for range 3 {
			wg.Add(1)
			go func() {
				defer wg.Done()
				_, err := e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 4000 * taka})
				ok <- err == nil
			}()
		}
		wg.Wait()
		close(ok)
		n := 0
		for v := range ok {
			if v {
				n++
			}
		}
		assert.Equal(t, 1, n, "6,500 due: only one 4,000 payment fits")
	})

	t.Run("discounts and cancellation", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		bina := e.invoiceOf(t, s, s.bina, "2026-03")
		chotu := e.invoiceOf(t, s, s.chotu, "2026-03")

		_, err = e.fs.SetDiscount(s.admin, bina.ID, 1000*taka, "")
		assert.Contains(t, details(err), "reason")
		_, err = e.fs.SetDiscount(s.admin, bina.ID, 7000*taka, "too much")
		assert.Contains(t, details(err), "amount_poisha")

		got, err := e.fs.SetDiscount(s.admin, bina.ID, 5000*taka, "admission waived (sibling)")
		require.NoError(t, err)
		assert.EqualValues(t, 1500*taka, got.DuePoisha())
		got, err = e.fs.SetDiscount(s.admin, bina.ID, 6500*taka, "full scholarship")
		require.NoError(t, err)
		assert.Equal(t, fees.StatusWaived, got.Status)

		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: chotu.ID, AmountPoisha: 500 * taka})
		require.NoError(t, err)
		_, err = e.fs.CancelInvoice(s.admin, chotu.ID, "billed by mistake")
		assert.Equal(t, "invoice_has_payments", errCode(t, err))

		asif := e.invoiceOf(t, s, s.asif, "2026-03")
		c, err := e.fs.CancelInvoice(s.admin, asif.ID, "student left in February")
		require.NoError(t, err)
		assert.Equal(t, fees.StatusCancelled, c.Status)
		assert.Zero(t, c.DuePoisha())
		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: asif.ID, AmountPoisha: 100})
		assert.Equal(t, "invoice_closed", errCode(t, err))

		assert.Equal(t, 2, countAudit(t, e, s, "invoice.discount"))
		assert.Equal(t, 1, countAudit(t, e, s, "invoice.cancel"))

		var reason string
		require.NoError(t, e.pool.QueryRow(context.Background(),
			`SELECT after->>'reason' FROM audit_logs WHERE action = 'invoice.cancel' AND entity_id = $1`, asif.ID).Scan(&reason))
		assert.Equal(t, "student left in February", reason)
	})

	t.Run("due list, collection report and statement", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		asif := e.invoiceOf(t, s, s.asif, "2026-03")
		bina := e.invoiceOf(t, s, s.bina, "2026-03")
		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: asif.ID, AmountPoisha: 6500 * taka})
		require.NoError(t, err)
		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: bina.ID, AmountPoisha: 1000 * taka, Method: fees.MethodBank})
		require.NoError(t, err)

		march := day("2026-03-01")
		dues, total, totals, err := e.fs.DueList(s.admin, fees.InvoiceFilter{Month: &march, ClassID: &s.c6}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.EqualValues(t, 2, total, "Bina (partial) and Chotu (unpaid)")
		assert.Len(t, dues, 2)
		assert.EqualValues(t, 2, totals.Invoices)
		assert.EqualValues(t, (6500+6500-1000)*taka, totals.DuePoisha)

		// Month summary counts paid invoices too (3 billed in Class 6).
		sum, err := e.fs.MonthSummary(s.admin, day("2026-03-20"))
		require.NoError(t, err)
		assert.EqualValues(t, 3, sum.Invoices)
		assert.EqualValues(t, 3*6500*taka, sum.TotalPoisha)
		assert.EqualValues(t, 7500*taka, sum.PaidPoisha)
		assert.EqualValues(t, (3*6500-7500)*taka, sum.DuePoisha)

		rep, err := e.fs.CollectionReport(s.admin, day("2026-03-01"), day("2026-03-31"))
		require.NoError(t, err)
		assert.Equal(t, 2, rep.Count)
		assert.EqualValues(t, 7500*taka, rep.AmountPoisha)
		assert.EqualValues(t, 6500*taka, rep.ByMethod[fees.MethodCash])
		assert.EqualValues(t, 1000*taka, rep.ByMethod[fees.MethodBank])
		require.Len(t, rep.ByDay, 1)
		assert.Equal(t, day("2026-03-15"), rep.ByDay[0].Date)
		_, err = e.fs.CollectionReport(s.admin, day("2026-03-31"), day("2026-03-01"))
		assert.Contains(t, details(err), "to")

		empty, err := e.fs.CollectionReport(s.admin, day("2026-02-01"), day("2026-02-28"))
		require.NoError(t, err)
		assert.Zero(t, empty.Count)
		assert.Empty(t, empty.ByDay)

		st, err := e.fs.Statement(s.admin, s.bina)
		require.NoError(t, err)
		assert.EqualValues(t, 6500*taka, st.BilledPoisha)
		assert.EqualValues(t, 1000*taka, st.PaidPoisha)
		assert.EqualValues(t, 5500*taka, st.DuePoisha)
	})

	t.Run("receipt HTML and PDF", func(t *testing.T) {
		s := e.newSchool(t)
		_, err := e.fs.GenerateInvoices(s.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		inv := e.invoiceOf(t, s, s.asif, "2026-03")
		pay, err := e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 2500 * taka})
		require.NoError(t, err)
		inv = e.invoiceOf(t, s, s.asif, "2026-03")

		html, err := fees.ReceiptHTML(fees.SchoolInfo{Name: "Dhaka Model School"}, pay, inv)
		require.NoError(t, err)
		assert.Contains(t, html, "মানি রসিদ")
		assert.Contains(t, html, "RCP-2026-000001")
		assert.Contains(t, html, "6,500.00")
		assert.Contains(t, html, "2,500.00")
		assert.Contains(t, html, "4,000.00", "due after this payment")

		// A later payment must not change what the first receipt shows.
		_, err = e.fs.CollectPayment(s.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 1000 * taka})
		require.NoError(t, err)
		inv = e.invoiceOf(t, s, s.asif, "2026-03")
		html, err = fees.ReceiptHTML(fees.SchoolInfo{Name: "Dhaka Model School"}, pay, inv)
		require.NoError(t, err)
		assert.Contains(t, html, `Paid so far</td><td class="amt">2,500.00`, "paid as of the first payment")
		assert.Contains(t, html, `Due</td><td class="amt">4,000.00`, "still the due as of the first payment")

		name, r, err := e.fs.ReceiptPDF(s.admin, pay.ID)
		if os.Getenv("CHROME_URL") == "" {
			assert.Equal(t, "pdf_unavailable", errCode(t, err))
			return
		}
		require.NoError(t, err)
		assert.Equal(t, "receipt-RCP-2026-000001.pdf", name)
		b, _ := io.ReadAll(r)
		assert.True(t, strings.HasPrefix(string(b), "%PDF-"))
	})

	t.Run("tenant isolation", func(t *testing.T) {
		a, b := e.newSchool(t), e.newSchool(t)
		_, err := e.fs.GenerateInvoices(a.admin, fees.GenerateInput{Month: day("2026-03-01")})
		require.NoError(t, err)
		inv := e.invoiceOf(t, a, a.asif, "2026-03")

		_, err = e.fs.GetInvoice(b.admin, inv.ID)
		assert.Equal(t, "invoice_not_found", errCode(t, err))
		_, err = e.fs.CollectPayment(b.admin, fees.PaymentInput{InvoiceID: inv.ID, AmountPoisha: 100})
		assert.Equal(t, "invoice_not_found", errCode(t, err))
		_, err = e.fs.SetDiscount(b.admin, inv.ID, 100, "steal")
		assert.Equal(t, "invoice_not_found", errCode(t, err))
		_, err = e.fs.CreateFeeStructure(b.admin, fees.FeeStructureInput{ClassID: a.c6, FeeHeadID: b.tuition, AmountPoisha: 100, Frequency: fees.Monthly})
		assert.Contains(t, details(err), "class_id")
		_, err = e.fs.CreateFeeStructure(b.admin, fees.FeeStructureInput{ClassID: b.c7, FeeHeadID: a.tuition, AmountPoisha: 100, Frequency: fees.Monthly})
		assert.Contains(t, details(err), "fee_head_id")

		list, total, err := e.fs.ListInvoices(b.admin, fees.InvoiceFilter{}, httpx.Page{Page: 1, PageSize: 20})
		require.NoError(t, err)
		assert.Zero(t, total)
		assert.Empty(t, list)
	})
}
