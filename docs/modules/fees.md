# Fees module (Phase 7)

Fee heads and structures, monthly invoices, discounts, payments with money receipts, due lists and collection reports.
Code: `backend/internal/modules/fees/` (money formatting: `internal/platform/money`, PDF: `internal/platform/pdf`).

All amounts are **integer poisha** (BIGINT; 1 BDT = 100 poisha). No floats anywhere. The receipt shows taka with
lakh grouping (`money.FormatTaka`: 1234567.50 → `12,34,567.50`).

## Tables

| Table | Notes |
|---|---|
| `fee_heads` | Tuition, Session, Exam ... (`name`, `name_bn`), unique name per school. |
| `fee_structures` | Year + class + head → `amount_poisha`, `frequency` monthly / yearly. Unique per year/class/head. |
| `invoices` | One per enrollment per month (`period` = first day of the month, **unique (enrollment_id, period)**). Total, discount, paid, status; check `discount + paid <= total`. |
| `invoice_items` | Lines copied from the structures at generation time (description + amount), so later changes don't rewrite old invoices. |
| `payments` | Money received against an invoice: amount, method cash / bank, reference, `receipt_no` unique per school, `received_by`. |
| `fee_counters` | Per school + kind (invoice / receipt) + year sequence for numbers. |

Numbers: invoices `INV-YYYYMM-NNNN`, receipts `RCP-YYYY-NNNNNN` (both sequential per school and year).

Status is derived (pure function `statusFor`, table-driven tests): `unpaid` → `partial` → `paid`; a full discount is
`waived`; `cancelled` is set only by cancelling.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/fee-heads` | fees:read / fees:write |
| PUT / DELETE | `/fee-heads/{id}` | fees:write (delete 409 `fee_head_in_use`) |
| GET / POST | `/fee-structures` (`?academic_year_id=&class_id=`) | fees:read / fees:write |
| PUT / DELETE | `/fee-structures/{id}` | fees:write |
| POST | `/invoices/generate` (`{month, class_id?, due_day?}`) | fees:write |
| GET | `/invoices?month=&class_id=&section_id=&enrollment_id=&status=` | fees:read |
| GET | `/invoices/{id}` | fees:read — items + payments |
| POST | `/invoices/{id}/discount` (`{amount_poisha, reason}`) | **fees:waive** |
| POST | `/invoices/{id}/cancel` (`{reason}`) | **fees:waive** |
| POST | `/payments` (`{invoice_id, amount_poisha, method, reference, notes}`) | payments:write |
| GET | `/payments/{id}` | fees:read |
| GET | `/payments/{id}/receipt.pdf` | fees:read — money receipt |
| GET | `/fees/dues?month=&class_id=&section_id=` | fees:read — due list + totals |
| GET | `/fees/collections?from=&to=&format=` | fees:read — by day and by method; `format=csv` downloads it for Excel |
| GET | `/fees/statements/{enrollmentId}` | fees:read |

Permissions: `fees:read`, `fees:write`, `payments:write` (admin, accountant); `fees:waive` (admin only).
Teachers have none of these.

## Rules

- **Invoice generation is idempotent.** Students who already have an invoice for the month are skipped; the
  unique index plus `ON CONFLICT DO NOTHING` means even two runs at the same moment can't double-bill
  (tested with 4 parallel runs). The response says `created`, `skipped` and `no_fees` (class without structures).
- The month must be inside the active academic year. `due_day` defaults to 10 (1–28).
- `monthly` heads go on every invoice; a `yearly` head (Session Fee) is billed once per enrollment — on the first
  invoice generated that year.
- **Payments**: partial payments allowed, more than the due → 422. The invoice row is locked (`FOR UPDATE`), so two
  counters taking money at once can't overpay. Cancelled or settled invoices → 409 `invoice_closed`. `method`
  defaults to `cash`.
- **Discount** is the new total discount (not added); 0 removes it; needs a reason (≥ 3 chars); discount + paid
  can't exceed the total.
- **Cancel** only an invoice without payments (409 `invoice_has_payments`), with a reason.
- **Audited** (`audit_logs`): fee structure create / update / delete, `invoices.generate` (one row per run with
  counts), `invoice.discount`, `invoice.cancel`, `payment.create`.
- Due list = unpaid + partial invoices; totals are for all pages. Collection report days are Asia/Dhaka days; the
  range is at most 366 days. Statements list cancelled invoices but leave them out of the totals.

## Collection report CSV

`GET /fees/collections?from=&to=&format=csv` streams the same report for
Excel: a UTF-8 BOM first (Bangla names show properly), one row per payment
(`paid_at` in Dhaka time, `amount_taka` as a plain decimal such as `1500.50`,
written from poisha with integer arithmetic), then a `TOTAL` row with the
payment count and the sum. The file is `collections-<from>-to-<to>.csv`, or
`collections-<day>.csv` for a single day. Any other `format` is 422.

## Money receipt PDF

A5 landscape, Bangla + English (`templates/receipt.html` → headless Chrome, same setup as the marksheet; Noto Sans
Bengali embedded). It shows the items, total, discount, "paid so far", due and the amount received now.
"Paid so far" and "Due" are **as of that payment**, so reprinting an old receipt shows the same numbers it showed on
the day. Filename `receipt-RCP-2026-000001.pdf`. 503 `pdf_unavailable` when `CHROME_URL` is empty.

Local headless Chrome is on host port **19222** (`CHROME_URL=ws://localhost:19222`) because Windows sometimes
reserves 9222.

## Seed (Dhaka Model School)

Heads Tuition (বেতন), Session (সেশন ফি), Exam (পরীক্ষা ফি). Classes 6–10: monthly tuition ৳1,200 / 1,300 / 1,400 /
1,600 / 1,800 and a yearly Session Fee ৳3,000. Invoices for last month and this month. Last month: roll 1 paid in
full, roll 2 paid half (cash), so the due list, collection report and receipts have data.
