-- ON CONFLICT DO NOTHING makes generation idempotent and safe if two runs
-- overlap: the second one simply gets no row back.
-- name: InsertInvoice :one
INSERT INTO invoices (
    id, school_id, invoice_no, enrollment_id, academic_year_id, class_id, section_id,
    period, issue_date, due_date, total_poisha
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
ON CONFLICT (enrollment_id, period) DO NOTHING
RETURNING *;

-- name: InsertInvoiceItem :exec
INSERT INTO invoice_items (id, school_id, invoice_id, fee_head_id, description, amount_poisha)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: GetInvoice :one
SELECT * FROM invoices
WHERE id = $1 AND school_id = $2;

-- name: GetInvoiceForUpdate :one
SELECT * FROM invoices
WHERE id = $1 AND school_id = $2
FOR UPDATE;

-- name: ListInvoiceItems :many
SELECT * FROM invoice_items
WHERE invoice_id = $1 AND school_id = $2
ORDER BY created_at, description;

-- Lines of several invoices at once (a statement), without one query each.
-- name: ListItemsForInvoices :many
SELECT * FROM invoice_items
WHERE school_id = sqlc.arg(school_id) AND invoice_id = ANY(sqlc.arg(invoice_ids)::uuid[])
ORDER BY invoice_id, created_at, description;

-- Enrollments that already have an invoice for the month.
-- name: ListInvoicedEnrollments :many
SELECT enrollment_id FROM invoices
WHERE school_id = $1 AND period = $2 AND enrollment_id = ANY(sqlc.arg(enrollment_ids)::uuid[]);

-- Yearly heads already billed to these enrollments (on any non-cancelled invoice).
-- name: ListBilledYearlyHeads :many
SELECT DISTINCT i.enrollment_id, it.fee_head_id
FROM invoice_items it
JOIN invoices i ON i.id = it.invoice_id AND i.status <> 'cancelled'
WHERE i.school_id = sqlc.arg(school_id) AND i.enrollment_id = ANY(sqlc.arg(enrollment_ids)::uuid[])
  AND it.fee_head_id = ANY(sqlc.arg(head_ids)::uuid[]);

-- name: UpdateInvoiceMoney :one
UPDATE invoices SET discount_poisha = $3, paid_poisha = $4, status = $5
WHERE id = $1 AND school_id = $2
RETURNING *;

-- name: ListInvoices :many
SELECT * FROM invoices
WHERE school_id = sqlc.arg(school_id)
  AND (sqlc.narg(period)::date IS NULL OR period = sqlc.narg(period))
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR section_id = sqlc.narg(section_id))
  AND (sqlc.narg(enrollment_id)::uuid IS NULL OR enrollment_id = sqlc.narg(enrollment_id))
  AND (sqlc.arg(status)::text = '' OR status = sqlc.arg(status))
  AND (NOT sqlc.arg(only_due)::boolean OR (status IN ('unpaid', 'partial')))
ORDER BY period DESC, invoice_no
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountInvoices :one
SELECT count(*) FROM invoices
WHERE school_id = sqlc.arg(school_id)
  AND (sqlc.narg(period)::date IS NULL OR period = sqlc.narg(period))
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR section_id = sqlc.narg(section_id))
  AND (sqlc.narg(enrollment_id)::uuid IS NULL OR enrollment_id = sqlc.narg(enrollment_id))
  AND (sqlc.arg(status)::text = '' OR status = sqlc.arg(status))
  AND (NOT sqlc.arg(only_due)::boolean OR (status IN ('unpaid', 'partial')));

-- Totals for the due list (same filters, only unpaid/partial).
-- name: SumDues :one
SELECT count(*)::bigint AS invoices,
       COALESCE(sum(total_poisha), 0)::bigint AS total,
       COALESCE(sum(discount_poisha), 0)::bigint AS discount,
       COALESCE(sum(paid_poisha), 0)::bigint AS paid
FROM invoices
WHERE school_id = sqlc.arg(school_id) AND status IN ('unpaid', 'partial')
  AND (sqlc.narg(period)::date IS NULL OR period = sqlc.narg(period))
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR section_id = sqlc.narg(section_id))
  AND (sqlc.narg(enrollment_id)::uuid IS NULL OR enrollment_id = sqlc.narg(enrollment_id));

-- SumMonth totals every non-cancelled invoice of one month (dashboards).
-- name: SumMonth :one
SELECT count(*)::bigint AS invoices,
       COALESCE(sum(total_poisha), 0)::bigint AS total,
       COALESCE(sum(discount_poisha), 0)::bigint AS discount,
       COALESCE(sum(paid_poisha), 0)::bigint AS paid
FROM invoices
WHERE school_id = $1 AND period = $2 AND status <> 'cancelled';
