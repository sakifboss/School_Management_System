# Dashboard module (Phase 8)

Home screens per role. Code: `backend/internal/modules/dashboard/`.

The module **owns no tables**. It reads everything through the other modules' Service interfaces (CLAUDE.md
rule 1), declared on the consumer side in `deps.go`. Because the calls run with the caller's context, every
module's own scope rules apply: a teacher's attendance numbers only cover their sections, the notice list is their
board, and so on.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission | Shows |
|---|---|---|---|
| GET | `/dashboard/admin[?from=&to=]` | dashboard:admin | active students, staff, teachers, other staff; classes, sections, subjects; today's attendance over all sections (marked sections, counts, percentage); fees this month, outstanding dues, today's and this month's collection, latest payments; fees collected in a chosen period (`fees_period`); exams draft / published; notices; upcoming events; recent activity |
| GET | `/dashboard/teacher` | attendance:read + linked staff record | the teacher (designation, has_photo); their sections (class teacher or subject) with today's attendance status; their subjects; draft exams of their classes; notices; upcoming events; today's classes and the next class; upcoming exams; marks left to enter; this month's attendance per section |
| GET | `/dashboard/accountant` | fees:read | the fees part of the admin dashboard; notices; upcoming events |

`dashboard:admin` is new (admin only). The teacher and accountant dashboards reuse the permissions of the data they
show. A login without a staff record gets 404 `not_staff` from the teacher dashboard.

## Rules

- "Today" is the Asia/Dhaka date.
- Attendance percentage = (present + late) / (marked − leave), 2 decimals (`attendance.Percentage`); `null` when
  nothing is marked yet.
- A new school without an active academic year still gets a dashboard (zeros) instead of an error.
- Lists are short: 5 notices (the caller's board), 5 latest payments of today, 5 upcoming events (the caller's,
  from the events module), 10 recent activity items (from the activity module; only with `audit:read`).
- `fees_period` (Admin A1): money received from `from` to `to`, both inclusive; give both or neither (neither =
  this month so far); at most 366 days, else 422. `other_staff` = `active_staff` − `teachers`.
- Counts (Admin A1): `classes` and `subjects` are the academics totals; `sections` adds up every class's sections.
- Teacher panel T1: `today_classes` come from the timetable module (the teacher's week, today's weekday, by start
  time); `next_class` is the first one starting after "now" (Dhaka), else the first class of the next day that has
  any (null with no routine). `upcoming_exams`: their classes' exams with a start date that are not over yet
  (end date, or start date if none, ≥ today), soonest first, at most 5. `pending_marks`: for each draft exam of
  their classes, the subjects they teach per section with `entered < expected`, counted by `exams.MarksProgress`
  with the same rule as publishing (an absent student counts as entered; an optional subject only expects the
  students who have a row). `attendance_month`: each of their sections from the 1st to today
  (`attendance.MonthlyReport` summed), with the usual percentage.
- Fees: `this_month` counts every non-cancelled invoice of the month (`fees.MonthSummary`); `outstanding` is every
  unpaid / partial invoice of any month.

## MVP end-to-end test

`backend/internal/app/mvp_test.go` builds the real router (`internal/app`, the same wiring `cmd/api` uses) on a
test Postgres and walks one school through the MVP over HTTP: academic setup → admissions → staff and logins →
teacher marks attendance → exam marks by the teacher, publish by the admin, GPA and merit → fee invoices
(idempotent), payments, discount, receipt PDF → notice with attachment → all three dashboards → a second school
sees none of it.
