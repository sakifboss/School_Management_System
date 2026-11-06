-- name: InsertPayment :one
INSERT INTO payments (id, school_id, receipt_no, invoice_id, enrollment_id, amount_poisha, method, reference, notes, paid_at, received_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
RETURNING *;

-- name: GetPayment :one
SELECT * FROM payments
WHERE id = $1 AND school_id = $2;

-- name: ListInvoicePayments :many
SELECT * FROM payments
WHERE invoice_id = $1 AND school_id = $2
ORDER BY paid_at;

-- Payments of several invoices at once (a statement).
-- name: ListPaymentsForInvoices :many
SELECT * FROM payments
WHERE school_id = sqlc.arg(school_id) AND invoice_id = ANY(sqlc.arg(invoice_ids)::uuid[])
ORDER BY paid_at;

-- name: ListPaymentsBetween :many
SELECT * FROM payments
WHERE school_id = sqlc.arg(school_id) AND paid_at >= sqlc.arg(from_ts) AND paid_at < sqlc.arg(to_ts)
ORDER BY paid_at;
