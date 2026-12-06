# Activity module (Admin A1)

"Who did what, when": the read side of the audit log, for the admin dashboard's Recent activities and the
activity log page. Code: `backend/internal/modules/activity/`.

The module owns no table. The rows are written by `platform/audit` inside each module's own transaction (CLAUDE.md
rule 7); this module only reads `audit_logs`. Actor names come from the auth module (`UserNames`), not from a join
on `users`.

## Endpoint

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/activity?entity=&page=&page_size=` | audit:read | newest first, paged; `entity` is one of attendance, event, exam, fee_structure, invoice, marks, notice, payment, staff, student, user |

`audit:read` already existed (admins).

Each item: `action` (e.g. `payment.create`), `entity`, `entity_id`, `actor` (`{id, full_name}`, or null for the
system, e.g. the seed), `created_at` and `details`: a few short fields of the change (title, full_name,
student_code, employee_code, receipt_no, invoice_no, amount_poisha, period, reason, ...). Bulky data (mark lists,
attendance statuses, ids) stays in the log only.

## What is logged

Already before A1: marks saves, exam publish / unlock, past attendance edits, fee structures, invoice generation,
discounts and cancellations, payments, user creation, password change / reset.

New in A1, so the feed shows everyday work: `student.admit`, `student.delete`, `staff.create`, `staff.delete`,
`notice.create`, `notice.delete`, `event.create`, `event.update`, `event.delete`. Each is written in the same
transaction as the change.

The system principal (`uuid.Nil`, used by the seed) is now logged with no actor instead of failing the
`actor_id` foreign key.

## Manual test (Bruno: `api/bruno/activity`)

1. As admin, collect a fee payment (Bruno `fees/collect-payment`) and run **activity-log**: the payment is first,
   with your name and the receipt number.
2. **activity-payments** filters to payments; `?entity=spaceship` → 422.
3. As teacher → 403.
