# School Management System — Web

React frontend for the School Management System. It talks only to the Go API described in
[`../backend/api/openapi.yaml`](../backend/api/openapi.yaml). Rules for working here: [`CLAUDE.md`](CLAUDE.md).

**Stack:** Vite 8 · React 19 · TypeScript 5.9 (strict, `noUncheckedIndexedAccess`) · TanStack Router (file-based) +
Query + Table · Tailwind CSS v4 + shadcn/ui (Radix) · react-i18next (bn/en) · openapi-fetch · Zod · Vitest + MSW ·
Playwright.

## Run it

Needs Node **22 LTS** (20.19+ works) and the API running on `:8080` (see the root README).

```bash
cd frontend
npm ci
npm run dev          # http://localhost:15173  (/api is proxied to :8080)
```

The dev server uses port **15173**, not Vite's 5173: Windows often reserves 5141–5240 for Hyper-V (the same reason
Postgres, Redis and Chrome use 15433 / 16379 / 19222).

## Scripts

| Script | What |
|---|---|
| `npm run dev` | Dev server with hot reload. Router + query devtools are off; put `VITE_DEVTOOLS=true` in `.env.local` to show them |
| `npm run build` | Generate routes, type-check, production build to `dist/` |
| `npm run gen:api` | Regenerate `src/lib/api/schema.d.ts` from `openapi.yaml` (commit the result) |
| `npm run lint` / `format` / `format:check` | ESLint / Prettier |
| `npm run typecheck` | `tsc` without emitting |
| `npm test` | Vitest unit + component tests (MSW mocks the API) |
| `npm run test:e2e` | Playwright on the production build (desktop + mobile). First time: `npx playwright install chromium` |

CI (`.github/workflows/frontend.yml`) runs: gen:api diff check, lint, format check, typecheck, tests, build, e2e.

## Layout

```
src/
  routes/          file-based routes (TanStack Router); _app = dashboard, _auth = sign-in pages, _portal = guardian/student
  features/<mod>/  api.ts (queries/mutations: the only place that calls the API), components/, schemas.ts
  components/
    ui/            shadcn components (added with the CLI)
    common/        DataTable, PageHeader, EmptyState, ErrorState, ConfirmDialog, MoneyText, DateText
    layout/        sidebar, topbar, portal bottom nav, theme + language switchers
  lib/
    api/           typed client, generated schema.d.ts, ApiError, file downloads
    format/        taka (poisha → ৳ with lakh grouping), Dhaka dates, Bangla numerals
    i18n.ts, theme.ts, query-client.ts, search.ts (URL list params)
  locales/         bn.json, en.json (same keys; a test checks)
```

## Auth (WEB 1)

- **Sign in:** `POST /auth/login` returns an access token (15 min), kept **only in memory** (`lib/auth/token.ts`);
  the API also sets the httpOnly `refresh_token` cookie, which JavaScript can't read.
- **Every request** gets `Authorization: Bearer …` from the client middleware (`lib/api/client.ts`). On a 401 it
  calls `POST /auth/refresh` **once for all concurrent requests** (`lib/auth/refresh.ts`), then replays them. Refresh
  tokens rotate, so two refreshes with the same cookie would look like theft and end the session.
- **Page load:** the root route's `beforeLoad` loads `/me` (after one silent refresh), and its result is
  `context.me` for every route. `_app` and `_portal` send signed-out users to `/login?redirect=…`; guardians and
  students go to `/portal`.
- **Permissions:** `hasPermission(me, 'x:y')`, `<Can permission="x:y">`, `requirePermission(context.me, 'x:y')` in a
  route's `beforeLoad` (sends to `/forbidden`), and `permission` on sidebar items. These are UX only; the API
  enforces access.
- **Pages:** `/login`, `/forgot-password`, `/reset-password?token=` (the link in the reset email),
  `/account/password`, `/forbidden`.
- When the session can't be refreshed, the app clears the cache, shows "session ended" and returns to sign in.

## Academic settings (WEB 2)

`/academics` (needs `academics:read`; editing needs `academics:write`), one tab per page:

- **Academic years:** create / edit / delete, and "set as active" (the API makes it the only active year).
- **Classes & sections:** cards ordered by level; sections with capacity (empty = no limit).
- **Subjects:** server-paginated table with `?page=&page_size=&q=` in the URL; CQ / MCQ / practical full and pass
  marks, checked like the API (pass <= full, at least one part).
- **Class subjects:** subjects × classes checkbox matrix with an "Optional" (4th subject) mark. One tab stop; arrow
  keys / Home / End move, Space ticks, `O` marks optional. Edits are batched (one `PUT` per changed class) and
  leaving with unsaved edits asks first.

Blocked deletes (409 `academic_year_active`, `academic_year_in_use`, `class_has_sections`, `section_in_use`,
`subject_in_use`) show why, in bn/en.

## Students (WEB 3)

`/students` (needs `students:read`; admitting, editing, import and promotion need `students:write`):

- **List:** filters for year, class, section, status and search, all in the URL. Teachers only see their sections,
  and a forbidden section filter explains itself (`section_not_assigned`).
- **Admission** (`/students/new`): student → guardians → class & roll → review, sent as one request. Each step
  validates before "Continue" (Enter works too); the next free roll is suggested. `roll_taken`,
  `guardian_phone_taken` (with "Use that guardian") and duplicate admission numbers go back to the right step and
  field. Existing guardians (siblings) can be searched with `sections:all`.
- **Profile** (`/students/$id?tab=`): overview + edit / delete, guardians (add, make primary, remove; the last one
  can't go), enrollments (history, change section / roll), documents (upload PDF / JPEG / PNG up to 5 MB, download
  under the API's filename, delete).
- **CSV import** (`/students/import`): template download, "Check file" (dry run, row errors), then import.
- **Promotion** (`/students/promote`): pick a section, tick students, target year / class / section, and rolls
  kept, numbered 1, 2, 3… or typed.

Test notes: Vitest uses Node's `File` / `Blob` / `FormData` (jsdom's can't be sent by Node's fetch) and stubs
`ResizeObserver`; route tests get 15 s. Link types are checked: `createAppRouter` only takes a `history`.

## Staff (WEB 4)

`/staff` (needs `staff:read`: admins and accountants; changes need `staff:write`: admins):

- **List:** type, status and search (name, ID, phone) in the URL. "Add staff" opens the new profile.
- **Profile** (`/staff/$id`): details, subjects taught and class-teacher sections this year; edit, delete (refused
  while the person still has duties, and the dialog says so up front) and "Create login" (the role follows the staff
  type; not for support staff).
- **Teaching assignments** (`/staff/assignments?academic_year_id=&class_id=`): subjects × sections of one class, a
  teacher select per cell. Edits are saved per section with the section's whole subject list (the API replaces the
  section in one transaction); a cell the API rejects is marked and stays unsaved.
- **Class teachers** (`/staff/class-teachers?academic_year_id=`): every section with its class teacher; set /
  replace / remove in one save.
- Teacher pickers list active staff of type teacher or admin (the API's rule). A saved person who can no longer teach
  (on leave, resigned) still shows in their cell.
- Grid pages share `SaveBar` and `LeaveGuard` (`components/common/unsaved-changes.tsx`).

## Attendance (WEB 5)

`/attendance` (needs `attendance:read`; marking needs `attendance:write`, past days `attendance:edit_past`):

- **Register** (`/attendance?section_id=&date=`): admins pick any section; teachers only their own (from
  `/staff/me`, default = their class-teacher section). Students nobody marked yet start as **present**. Tap a status
  to cycle present → absent → late → leave; keyboard: the status column is one tab stop, ↑ ↓ Home End move, P A L V
  (or 1–4) set a status and move to the next student. Remarks per student.
- Sticky bar: live counts, "All present", Save (the whole register in one PUT). The save is optimistic: shown as
  saved at once; if it fails the register goes back and the changes are kept. Leaving, or switching section / day,
  with unsaved changes asks first.
- Past days: editable for admins (audited by the API), read-only for teachers. Future days can't be picked.
- **Daily report** (`/attendance/daily?date=&class_id=`): per-section counts, not marked, the API's percentage;
  rows open the register for that day.
- **Monthly report** (`/attendance/monthly?section_id=&month=`): per-student totals and the API's CSV.
- **Student profile → Attendance** (only with `attendance:read`): a month's totals and days.
- Percentages always come from the API (`formatPercent` only formats them).
- `useMySections()` (features/staff) lists the sections a user can work with; the exams pages use it too.

## Exams (WEB 6)

`/exams` (needs `exams:read`; setup needs `exams:write`, marks `marks:write`, publish / unlock `exams:publish`):

- **List** (`/exams?academic_year_id=&class_id=`): exams of a year (the active one by default) with their status.
- **Setup wizard**: `/exams/new` (step 1: class, name, dates; the API copies the class's subjects in), then
  `/exams/$examId/setup?step=subjects|review|details`: each subject's date and marks scheme in a dialog (pass ≤ full,
  at least one part; `exam_has_marks` explained once marks exist), then a review. Draft exams only.
- **Marks grid** (`/exams/$examId/marks?subject_id=&section_id=`): one subject × one section, a column per part
  (CQ / MCQ / practical with full marks above 0) plus Absent.
  - Keyboard like a spreadsheet: Enter / ↓ next student, Shift+Enter / ↑ previous, ← → between parts, Esc undoes a
    cell. Bangla digits (০–৯) are accepted.
  - Inline checks: whole numbers from 0 to the part's full marks ("Max 70"); valid marks below the pass marks are
    red (and announced). An invalid row is never sent.
  - **Per-row autosave**: when focus leaves a row (or Enter on the last row) that one student is saved with a
    one-row PUT; each row shows saving / saved / not saved / the error with Retry. Leaving the page with an unsaved
    row asks first.
  - Teachers: their own subjects first; other subjects and published exams are read-only (`editable` from the API).
- **Publish** (`exams:publish`): the API computes GPAs and merit positions and locks the marks. `marks_missing`
  shows the count per subject, with "Publish anyway" (`allow_missing`). **Unlock** asks for a reason (audited).
- **Results** (`/exams/$examId/results?section_id=`): the API's merit list (position, total, GPA, grade, pass / fail
  in n subjects) and a marksheet page per student (`/exams/$examId/results/$enrollmentId`) with failed parts in red.
- **Marksheet PDF**: rendered by the API (headless Chrome), saved under its filename; `pdf_unavailable` is explained.
- **Student profile → Results** (only with `exams:read`): published results of each enrollment, with PDF.
- GPA, grades, pass / fail and positions always come from the API (rule 11); the frontend only shows them.

## Fees (WEB 7)

`/fees` (needs `fees:read`; taking money `payments:write`, setup `fees:write`, discounts / cancelling `fees:waive`):

- **Collect fee** (`/fees?q=&enrollment_id=&payment_id=`), the counter, one step per URL state:
  1. search an active student (name, ID, phone);
  2. their statement (billed / discount / paid / due from the API) and the invoices still owed, oldest first, with
     lines and payments on demand;
  3. pay one invoice: amount in taka (the full due by default, partial allowed, Bangla digits and commas accepted,
     never more than the due), cash or bank with a reference;
  4. the receipt (receipt no., amount, what is still due on the invoice) with the API's PDF, then "Collect another".
  An invoice settled at another counter meanwhile (`invoice_closed`) refreshes the dues.
- **Discount / cancel** (`fees:waive`, admins): the new total discount up to total − paid (a full discount waives
  the invoice), or cancel an invoice without payments; both need a reason (audited by the API).
- **Due list** (`/fees/dues?month=&class_id=&section_id=&page=`): unpaid and partly paid invoices with the API's
  totals (all pages), each with a link to the counter.
- **Collections** (`/fees/collections?from=&to=`): total, count, cash / bank, per day and every payment with its
  receipt PDF; "Download for Excel (CSV)" saves the API's CSV of the range.
- **Setup** (`/fees/setup`, `fees:write`): fee heads, amounts per class (monthly / yearly) and "Generate invoices"
  for a month (idempotent in the API; shows created / skipped / without amounts).
- **Student profile → Fees** (only with `fees:read`): the statement, each invoice's lines and payments, receipt PDFs.
- Amounts are typed in taka and sent as integer poisha (`parseTaka`, no floats); every total comes from the API.

## Notices and dashboards (WEB 8)

- **Notices** (`/notices?state=&page=`, needs `notices:read`):
  - Managers (`notices:write`) see every notice with its state (showing / scheduled / expired) and write / edit
    them: title, text, roles (none ticked = everyone), class and section (a section alone is enough), "show from"
    and "show until" as Dhaka time (`datetime-local`, sent as `+06:00`; empty "show from" = now, or unchanged on
    edit), pin.
  - A notice page (`/notices/$noticeId`) shows its text and attachments (download); managers attach PDF / JPEG /
    PNG files (5 MB, at most 5), remove them, edit and delete.
  - Everyone else gets their board (the API decides what is on it).
- **Dashboard** (`/`), picked by permission, every number from the API:
  - admin (`dashboard:admin`): students, staff, teachers, exams; today's attendance (sections marked, counts,
    percentage); fees this month / outstanding / collected today and this month; today's payments; notices;
  - teacher (`attendance:read` with a staff record): own sections with today's attendance and "Mark attendance",
    exams open for marks, subjects, notices; a login without a staff record falls back to the board;
  - accountant (`fees:read`): fee snapshot, counter shortcuts, today's payments, notices;
  - anyone else with `notices:read`: the notice board.
- **MVP e2e** (`e2e/mvp.spec.ts`): sign in → dashboard → notice → attendance → marks and publish → fee and receipt →
  sign out, on desktop and a phone.

## Timetable (WEB 9)

`/timetable` (needs `timetable:read`; editing and setup `timetable:write`):

- **Routine** (`/timetable?section_id=` | `staff_id=` | `room_id=`): a grid with a row per day (Saturday to
  Thursday, Friday when used) and a column per period, breaks shaded. "Show" switches between a section's, a
  teacher's and a room's week; with nothing in the URL a teacher sees their own week, an admin the first section.
  "Download PDF" saves the API's routine PDF.
- **Editing** (section routines, admins): drag a class by its handle to another slot (dnd-kit; mouse, touch or
  keyboard: space, arrows, space), or use the pencil to change or move it, + to add one (the subject's assigned
  teacher is picked), the bin to remove it. Breaks take no classes.
- **Clashes come from the API**: a refused move stays where it was and the slot it aimed at turns red with each
  conflict in the UI language ("Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period."),
  built from `details.conflicts`; the dialog lists them too. Screen readers hear subject and slot names.
- **Setup** (`/timetable/setup`): periods (name, start / end, break) and rooms (name, seats), with `period_in_use`
  / `room_in_use` explained.

## Admin A1: dashboard, calendar, activity log

- **Admin dashboard** (`/?from=&to=`): students, teachers (links to `/staff?staff_type=teacher`), other staff,
  classes with sections, subjects and exams; today's attendance; **fee collection** for a period (this month so
  far by default; pick from / to and "Show", the period lives in the URL) with the split by payment method;
  upcoming events (`events:read`), the notice board, recent activity (`audit:read`) and the fee snapshot.
  Teacher and accountant dashboards show the upcoming events too. Every number comes from the API.
- **Calendar** (`/calendar?month=YYYY-MM&category=`, `events:read`): a Saturday-to-Friday month grid (tablets and
  up) and the month's agenda list (all sizes); previous / next / this month, a category filter. Managers
  (`events:write`) add an event from the header or the + of a day, and open an event to edit or delete it. An
  event has a title, category, one or more days, all day or a start / end time, a place, details and who it is
  for (nobody ticked = everyone).
- **Activity log** (`/activity?entity=&page=`, `audit:read`): who did what and when, read from the audit log,
  as a sentence in the UI language ("Nasrin Akter collected a payment · RCP-1 · ৳1,500.00"), filtered by type.
- **Sidebar**: Teachers, Calendar and Activity log; the current item is the most specific match of path and
  search params, so `/staff?staff_type=teacher` marks Teachers and `/staff` marks Staff.

## Teacher T1: Teacher panel, My profile, My classes

- **Teacher panel menu**: a teacher (role `teacher` without `dashboard:admin`) gets their own sidebar: Dashboard,
  My profile, My classes, Class routine, Attendance, My students, Exams & results, Notices, Calendar, Settings.
  No fees, staff or academic settings; the API enforces the same limits (and only the teacher's own sections).
- **My profile** (`/profile`, also in the account menu): photo, name, ID, designation, read-only details from the
  office and the subjects / class-teacher sections of this year. Phone, address and qualification are saved with
  `PUT /staff/me`. The photo (JPEG / PNG / WebP, 2 MB at most) is uploaded as multipart and shown through
  `GET /staff/{id}/photo` (fetched with the token, kept as a data URL in the query cache).
- **My classes** (`/my-classes`): each section with subjects, head count and today's register status, and links
  to attendance, students, routine and marks.
- **Teacher dashboard**: welcome card, today's routine with the next class, this month's attendance per section,
  marks to enter (each links to `/exams/$examId/marks?subject_id&section_id`), upcoming exams, notices, events.

## Conventions

- Server data only in TanStack Query; keys are `[module, entity, params]`.
- No hardcoded UI text: every string is an i18n key (`t('...')` keys are type-checked against `en.json`).
- Money arrives as integer poisha and is shown with `<MoneyText>` / `formatTaka`; dates with `<DateText>`.
- Lists keep `page`, `page_size`, `q` and filters in the URL (`listSearchSchema`).
- Files (PDF/CSV) are fetched as blobs and saved with the `Content-Disposition` filename.
