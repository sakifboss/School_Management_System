package fees_test

import (
	"os"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	authmod "github.com/sakifboss/School_Management_System/backend/internal/modules/auth"
	"github.com/sakifboss/School_Management_System/backend/internal/modules/fees"
	"github.com/sakifboss/School_Management_System/backend/internal/platform/testutil"
)

func TestFeesHTTP(t *testing.T) {
	e := newEnv(t)
	api := testutil.NewAPI(t, fees.NewHandler(e.fs).Routes)
	s := e.newSchool(t)
	admin := api.AsUser(s.id, s.adminID, fees.PermRead, fees.PermWrite, fees.PermPayments, fees.PermWaive)
	// A real user: generating invoices and taking payments write audit rows
	// whose actor_id must reference an existing user.
	acc, err := e.auth.CreateUser(s.ctx, authmod.CreateUserInput{
		SchoolID: &s.id, Email: "acc@" + s.id.String() + ".test", Password: "Account@123", FullName: "Accountant", Roles: []string{"accountant"},
	})
	require.NoError(t, err)
	accountant := api.AsUser(s.id, acc.ID, fees.PermRead, fees.PermWrite, fees.PermPayments)
	nobody := api.As(s.id)

	var invoiceID, paymentID string

	t.Run("setup endpoints", func(t *testing.T) {
		assert.Equal(t, 403, api.Do("GET", "/api/v1/fee-heads", nobody, nil).Code)
		r := api.Do("GET", "/api/v1/fee-heads", accountant, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 2)

		r = api.Do("POST", "/api/v1/fee-structures", accountant, map[string]any{"class_id": s.c7, "fee_head_id": s.tuition, "amount_poisha": 0, "frequency": "weekly"})
		assert.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "amount_poisha")
		assert.Contains(t, r.ErrDetails(), "frequency")

		r = api.Do("GET", "/api/v1/fee-structures?class_id="+s.c6.String(), accountant, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["data"], 2)
	})

	t.Run("generate and list invoices", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/invoices/generate", accountant, map[string]any{"month": "2026-03"})
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, map[string]any{"month": "2026-03", "created": 3.0, "skipped": 0.0, "no_fees": 1.0}, r.JSON())

		r = api.Do("POST", "/api/v1/invoices/generate", accountant, map[string]any{"month": "March"})
		assert.Equal(t, 422, r.Code)

		r = api.Do("GET", "/api/v1/invoices?month=2026-03&section_id="+s.sixA.String(), accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		data := r.JSON()["data"].([]any)
		require.Len(t, data, 2)
		inv := data[0].(map[string]any)
		invoiceID = inv["id"].(string)
		assert.Equal(t, 650000.0, inv["total_poisha"])
		assert.Equal(t, 650000.0, inv["due_poisha"])
		assert.Equal(t, "2026-03", inv["month"])
		assert.Equal(t, "unpaid", inv["status"])

		r = api.Do("GET", "/api/v1/invoices?status=bogus", accountant, nil)
		assert.Equal(t, 422, r.Code)

		r = api.Do("GET", "/api/v1/invoices/"+invoiceID, accountant, nil)
		require.Equal(t, 200, r.Code)
		assert.Len(t, r.JSON()["items"], 2)
	})

	t.Run("payment and receipt", func(t *testing.T) {
		r := api.Do("POST", "/api/v1/payments", accountant, map[string]any{"invoice_id": invoiceID, "amount_poisha": 9999999})
		assert.Equal(t, 422, r.Code)

		r = api.Do("POST", "/api/v1/payments", accountant, map[string]any{"invoice_id": invoiceID, "amount_poisha": 200000, "method": "cash"})
		require.Equal(t, 201, r.Code, r.Body.String())
		p := r.JSON()
		paymentID = p["id"].(string)
		assert.Equal(t, "RCP-2026-000001", p["receipt_no"])
		assert.Equal(t, 200000.0, p["amount_poisha"])

		r = api.Do("GET", "/api/v1/invoices/"+invoiceID, accountant, nil)
		assert.Equal(t, "partial", r.JSON()["status"])
		assert.Equal(t, 450000.0, r.JSON()["due_poisha"])

		r = api.Do("GET", "/api/v1/payments/"+paymentID+"/receipt.pdf", accountant, nil)
		if os.Getenv("CHROME_URL") == "" {
			assert.Equal(t, 503, r.Code)
		} else {
			require.Equal(t, 200, r.Code, r.Body.String())
			assert.Equal(t, "application/pdf", r.Header().Get("Content-Type"))
			assert.Contains(t, r.Header().Get("Content-Disposition"), "receipt-RCP-2026-000001.pdf")
			assert.True(t, strings.HasPrefix(r.Body.String(), "%PDF-"))
		}
	})

	t.Run("waivers need fees:waive", func(t *testing.T) {
		body := map[string]any{"amount_poisha": 100000, "reason": "sibling discount"}
		assert.Equal(t, 403, api.Do("POST", "/api/v1/invoices/"+invoiceID+"/discount", accountant, body).Code)
		r := api.Do("POST", "/api/v1/invoices/"+invoiceID+"/discount", admin, body)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, 350000.0, r.JSON()["due_poisha"])

		r = api.Do("POST", "/api/v1/invoices/"+invoiceID+"/cancel", admin, map[string]any{"reason": "mistake"})
		assert.Equal(t, 409, r.Code)
		assert.Equal(t, "invoice_has_payments", r.ErrCode())
	})

	t.Run("reports", func(t *testing.T) {
		r := api.Do("GET", "/api/v1/fees/dues?month=2026-03&class_id="+s.c6.String(), accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body := r.JSON()
		assert.Len(t, body["data"], 3)
		totals := body["totals"].(map[string]any)
		assert.Equal(t, 3.0, totals["invoices"])
		assert.Equal(t, (650000*3-200000-100000)*1.0, totals["due_poisha"])

		// One student's dues: the totals follow the enrollment filter too.
		r = api.Do("GET", "/api/v1/fees/dues?enrollment_id="+s.asif.String(), accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		body = r.JSON()
		mine := body["data"].([]any)
		totals = body["totals"].(map[string]any)
		require.NotEmpty(t, mine)
		assert.Equal(t, float64(len(mine)), totals["invoices"], "only this student's invoices")
		var due float64
		for _, inv := range mine {
			due += inv.(map[string]any)["due_poisha"].(float64)
		}
		assert.Equal(t, due, totals["due_poisha"])

		r = api.Do("GET", "/api/v1/fees/collections?from=2026-03-01&to=2026-03-31", accountant, nil)
		require.Equal(t, 200, r.Code)
		assert.Equal(t, 200000.0, r.JSON()["amount_poisha"])
		assert.Equal(t, 200000.0, r.JSON()["by_method"].(map[string]any)["cash"])

		// The same report as an Excel-friendly CSV.
		r = api.Do("GET", "/api/v1/fees/collections?from=2026-03-01&to=2026-03-31&format=csv", accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, "text/csv; charset=utf-8", r.Header().Get("Content-Type"))
		assert.Equal(t, "attachment; filename=collections-2026-03-01-to-2026-03-31.csv", r.Header().Get("Content-Disposition"))
		csvBody := strings.TrimPrefix(r.Body.String(), "\xEF\xBB\xBF")
		assert.True(t, strings.HasPrefix(csvBody, "receipt_no,paid_at,"), csvBody)
		assert.Contains(t, csvBody, "TOTAL,,,payments: 1,,,,,,,,2000.00")
		assert.Equal(t, 403, api.Do("GET", "/api/v1/fees/collections?format=csv", nobody, nil).Code)
		r = api.Do("GET", "/api/v1/fees/collections?format=xlsx", accountant, nil)
		require.Equal(t, 422, r.Code)
		assert.Contains(t, r.ErrDetails(), "format")

		r = api.Do("GET", "/api/v1/fees/collections", accountant, nil)
		require.Equal(t, 200, r.Code, "defaults to today")
		assert.Equal(t, "2026-03-15", r.JSON()["from"])

		r = api.Do("GET", "/api/v1/fees/statements/"+s.asif.String(), accountant, nil)
		require.Equal(t, 200, r.Code, r.Body.String())
		assert.Equal(t, 650000.0, r.JSON()["billed_poisha"])
		// Each invoice comes with its lines and payments, as the Invoice schema says.
		var lines, paid float64
		for _, inv := range r.JSON()["invoices"].([]any) {
			m := inv.(map[string]any)
			lines += float64(len(m["items"].([]any)))
			for _, p := range m["payments"].([]any) {
				paid += p.(map[string]any)["amount_poisha"].(float64)
			}
		}
		assert.Positive(t, lines, "invoice items")
		assert.Equal(t, r.JSON()["paid_poisha"], paid, "the payments add up to paid_poisha")
	})
}
