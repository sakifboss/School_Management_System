# Dashboard module (Phase 8)

Home screens per role. Code: `backend/internal/modules/dashboard/`.

The module **owns no tables**. It reads everything through the other modules' Service interfaces (CLAUDE.md
rule 1), declared on the consumer side in `deps.go`. Because the calls run with the caller's context, every
module's own scope rules apply: a teacher's attendance numbers only cover their sections, the notice list is their
board, and so on.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission | Shows |
|---|---|---|---|
| GET | `/dashboard/admin` | dashboard:admin | active students, staff, teachers; today's attendance over all sections (marked sections, counts, percentage); fees this month, outstanding dues, today's and this month's collection, latest payments; exams draft / published; notices |
| GET | `/dashboard/teacher` | attendance:read + linked staff record | the teacher's sections (class teacher or subject) with today's attendance status; their subjects; draft exams of their classes; notices |
| GET | `/dashboard/accountant` | fees:read | the fees part of the admin dashboard; notices |

`dashboard:admin` is new (admin only). The teacher and accountant dashboards reuse the permissions of the data they
show. A login without a staff record gets 404 `not_staff` from the teacher dashboard.

## Rules

- "Today" is the Asia/Dhaka date.
- Attendance percentage = (present + late) / (marked − leave), 2 decimals (`attendance.Percentage`); `null` when
  nothing is marked yet.
- A new school without an active academic year still gets a dashboard (zeros) instead of an error.
- Lists are short: 5 notices (the caller's board), 5 latest payments of today.
- Fees: `this_month` counts every non-cancelled invoice of the month (`fees.MonthSummary`); `outstanding` is every
  unpaid / partial invoice of any month.

## MVP end-to-end test

`backend/internal/app/mvp_test.go` builds the real router (`internal/app`, the same wiring `cmd/api` uses) on a
test Postgres and walks one school through the MVP over HTTP: academic setup → admissions → staff and logins →
teacher marks attendance → exam marks by the teacher, publish by the admin, GPA and merit → fee invoices
(idempotent), payments, discount, receipt PDF → notice with attachment → all three dashboards → a second school
sees none of it.
