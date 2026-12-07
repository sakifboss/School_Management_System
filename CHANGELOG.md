# Changelog

All notable changes to this project are documented here.
Format follows [Keep a Changelog](https://keepachangelog.com/); versions follow SemVer.

## [Unreleased]

### Added — WEB Emergency contacts (every panel)
- Topbar "Emergency" button on every panel (icon only on phones) opens a sheet: the school's numbers in the office's order, then the national numbers (999, 1098, 109). Every number is a `tel:` link, so one tap calls on a phone.
- Dashboard card on the office dashboard and the Parents / Students portal home: the first school numbers plus 999, with "See all".
- Admin page `/emergency-contacts` (`emergency:write`, menu "Emergency contacts"): add, edit and delete numbers (name, Bangla name, phone, type, notes; API errors on the fields), move up / down buttons to set the order (keyboard friendly), the national numbers shown read only.
- Activity log wording for add, edit, delete and reorder. Bangla and English text; Bangla digits in Bangla.
- Tests: component tests against an in-memory emergency API fake; a Playwright test (add, reorder, call link in the sheet; student portal at 360px without horizontal scroll).

### Added — Emergency contacts (API)
- `GET /emergency-contacts` for every role (`emergency:read`): the built-in country-wide numbers (999 national emergency, 1098 child helpline, 109 violence against women and children helpline) and the school's own numbers in the office's order.
- Office (`emergency:write`, admin): `POST /emergency-contacts`, `PUT/DELETE /emergency-contacts/{id}`, `PUT /emergency-contacts/order`. Name, Bangla name, phone (3–15 digits), category (school, police, fire, hospital, ambulance, helpline, ...), notes; at most 50 per school; every change audited.
- Migration 17 (`emergency_contacts`, the two permissions). Seed: the demo school's office number; local numbers are left for the office to add and check.
- Unit, service and HTTP tests, openapi with examples (`schema.d.ts` regenerated), 6 Bruno requests, `docs/modules/emergency.md`.

### Added — Parent P2 (API): results, fees, notice board
- Results: `GET /parent/children/{id}/results` (this year's published exams with GPA, grade and merit position), `/results/{examId}` (marksheet) and `/results/{examId}/marksheet.pdf`. Draft or unknown exams get 404 `result_not_found`.
- Fees: `GET /parent/children/{id}/fees` (billed, paid, due and overdue over all the child's enrollments, every invoice with lines and payments) and `/payments/{paymentId}/receipt.pdf` (only for a payment on that child's invoices).
- Notice board: `GET /parent/notices` (paged), `/parent/notices/{id}`, `/parent/notices/{id}/attachments/{attachmentId}`, with the notices module's visibility rules (school-wide, guardians, the children's classes and sections).
- Results and fees never take an enrollment id from the request; another guardian's child gets 404 `student_not_found`. No migration. `exams.MarksheetResponse`, `exams.ResultSummaryResponse` and `fees.InvoiceResponse` are exported so the shapes match the office's.
- Service and HTTP tests, openapi with examples (`schema.d.ts` regenerated), 8 Bruno requests, `docs/modules/parentportal.md`.

### Added — WEB Parent P1: Parents panel menu, child dashboard, attendance, routine, guardian logins
- The portal has a menu now: a sidebar (a sheet on phones) plus the bottom bar on phones, and the account menu with logout. Guardians get Dashboard, My children, Attendance, Class routine, My profile and Settings (change password).
- Parent dashboard: welcome card, a child switcher (choice kept in the URL), the chosen child's photo, class, roll and today's attendance, this month's numbers, today's routine with the next class, the month summary, notices and upcoming events.
- My children (cards with class, roll and status) and each child's profile; another student's id shows "Child not found". Attendance: month calendar with prev / next month, every marked day with its remarks, month and year summary. Class routine: the week grid (read only) with the next class. My profile: the guardian's own details and linked children. A child not enrolled this year gets a clear empty state.
- Office: the student's Guardians tab shows "Has login" and, for `students:write`, "Create login" (email + password, API errors on the fields).
- Build: React, react-dom and scheduler are pinned to one chunk; with the new routes rolldown had put React in two chunks and every page crashed in the production build.
- Tests: Parents panel pages against an in-memory parent API fake, guardian login dialog, portal menu helpers; a Playwright test (dashboard, switch child, attendance, routine, no horizontal scroll at 360px). Demo logins `student@dms.edu.bd` and `parent@dms.edu.bd` in docs/modules/auth.md.

### Added — Parent P1 (API): guardian logins, Parents panel
- Guardian logins: `guardians.user_id` and the `portal:guardian` permission for the `guardian` role (migration 16); `POST /guardians/{id}/account` (`students:write`, audit `guardian.account_create`). Guardian responses have `has_login`.
- Parents panel (`portal:guardian`): `GET /parent/me` (guardian + linked children), `/parent/dashboard?student_id=`, `/parent/children/{id}`, `/parent/children/{id}/attendance?month=YYYY-MM`, `/parent/children/{id}/routine`. A child id works only for the guardian's own linked children; any other id gets 404 `student_not_found`. Guardians see their children's photos and their children's class/section notices.
- The Student panel builds its pages for a `Subject` (the student, or a parent's child), so both panels share the logic and response shapes. Student dashboards now have `today_status`.
- Seed: `parent@dms.edu.bd` / `Parent@12345` (Jamal Islam, two children). Service and HTTP tests, openapi with examples (`schema.d.ts` regenerated), 6 Bruno requests, `docs/modules/parentportal.md`.

### Added — Student S1 (API): student logins, photos, Student panel
- Student logins: `students.user_id` (migration 15); `POST /students/{id}/account` (`students:write`) gives an active student a login with the `student` role (audit `student.account_create`). Student responses have `has_login` and `has_photo`.
- Student photos: `PUT/DELETE /students/{id}/photo` (office) and `GET /students/{id}/photo` (staff in scope, or the student themself; anyone else 404). JPEG/PNG/WebP up to 2 MB, stored in Postgres.
- Student panel (`portal:student`, student role only): `GET /student/me`, `/student/attendance?month=YYYY-MM`, `/student/routine`, `/student/dashboard`. No route takes an id: the student comes from the login, so a changed URL can't reach anyone else. A student's section scope is their own section (notice board = school-wide + their class/section).
- Today's classes / next class logic moved to `timetable.TodayAndNext` (shared with the teacher dashboard).
- Seed: `student@dms.edu.bd` / `Student@12345` (Rafiq Islam, 6-A). Service and HTTP tests, openapi with examples (`schema.d.ts` regenerated), 8 Bruno requests, `docs/modules/studentportal.md`.

### Added — WEB Teacher T1: Teacher panel menu, My profile, My classes, teacher dashboard
- Teacher panel sidebar for teachers (without the admin dashboard): Dashboard, My profile, My classes, Class routine, Attendance, My students, Exams & results, Notices, Calendar, Settings. Fees, staff and academic settings are not in it (the API refuses them too). Admins keep the full menu.
- My profile (`/profile`, also in the account menu): photo, name, ID, designation, status, read-only details and what the teacher teaches; phone, address and qualification saved with `PUT /staff/me` (field errors from the API on the form); add, change and remove the photo (JPEG / PNG / WebP up to 2 MB, checked before upload). A login without a staff record sees an empty state.
- My classes (`/my-classes`): one card per section (class-teacher sections first) with subjects, head count, today's register status and shortcuts to attendance, students, routine and marks.
- Teacher dashboard: welcome card with photo, designation, ID and subjects; classes today, sections, students and marks left; today's routine with the next class highlighted (or the next class day); this month's attendance per section; marks to enter per exam subject linking straight to its grid; upcoming exams.
- Admin staff profile shows the photo; `staff:write` can set or remove it.
- Tests: Teacher panel menu, My profile (save, API errors, photo upload / remove, wrong file type), My classes, admin photo, dashboard helpers and the new dashboard; a Playwright test (dashboard, edit profile with a photo, my classes).

### Added — Teacher T1 (API): My Profile, photos, teacher dashboard
- Uploaded files are stored in Postgres (migration 14, table `stored_files`, `platform/storage.DB`) by default, so student documents, notice attachments and photos survive redeploys on hosts without a lasting disk (Render free). `STORAGE_DRIVER=local` keeps the disk store.
- My Profile: `PUT /staff/me` changes the logged-in staff member's phone, address and qualification (audit `staff.self_update`); staff photos with `PUT/DELETE /staff/me/photo`, `GET /staff/{id}/photo` (own photo, or `staff:read`) and admin `PUT/DELETE /staff/{id}/photo`. JPEG/PNG/WebP up to 2 MB, type read from the bytes. Staff responses have `has_photo`.
- Teacher dashboard: designation and `has_photo`; `today_classes` and `next_class` from the routine; `upcoming_exams`; `pending_marks` (subjects of draft exams with marks left, counted like publishing); `attendance_month` per section.
- Tests (storage, self-service service + HTTP, dashboard), openapi with examples (`schema.d.ts` regenerated), 5 Bruno requests, docs.

### Added — WEB A1: admin dashboard, calendar, activity log
- Admin dashboard: teachers, other staff, classes with sections and subjects; fee collection for a chosen period (`?from&to` in the URL, checked before it is sent) with the split by payment method; upcoming events and recent activity panels. Teacher and accountant dashboards show upcoming events.
- Calendar (`/calendar`): Saturday-to-Friday month grid and agenda list, month navigation and category filter in the URL; managers add, edit and delete events (all day or timed, one or more days, place, audience) with field checks and API errors mapped to fields.
- Activity log (`/activity`): who did what and when, as a bn / en sentence with money in ৳, filtered by type, paged.
- Sidebar: Teachers (staff filtered to teachers), Calendar and Activity log; the most specific item is marked current.
- Tests: calendar helpers and form schema, calendar page against an in-memory events API fake, activity page, dashboard period form, sidebar matching; a Playwright test (add an event, see it, delete it).

### Added — Admin A1 (API): calendar, dashboard counts, recent activity
- Events (school calendar): table `events` (migration 13) with category, date range, optional time, location and audience roles; `GET /events?from&to`, `GET /events/upcoming`, `GET/PUT/DELETE /events/{id}`, `POST /events`. Permissions `events:read` (every role, portals included) and `events:write` (admin).
- Activity log: `GET /activity` (`audit:read`) reads the audit log as "who did what, when", with the actor's name and short details (title, name, receipt no., amount).
- Admin dashboard: `classes`, `sections`, `subjects`, `other_staff`, `fees_period` (money received from `?from` to `?to`, default this month so far), `upcoming_events` and `recent_activity`. Teacher and accountant dashboards get `upcoming_events` too.
- Audit rows for student admission and deletion, staff creation and deletion, notice creation and deletion and every event change, so Recent activities shows everyday work.
- Seed: this year's national holidays and five school events in the coming weeks. Service and handler tests, openapi with examples, 11 Bruno requests, `docs/modules/events.md` and `docs/modules/activity.md`.

### Fixed — audit log
- A change made by the system principal (the seed's notices) is logged with no actor instead of failing the `actor_id` foreign key.

### Added — free demo deployment
- `docs/DEPLOY-FREE.md`: the MVP online for free with no card: web app on Vercel (`frontend/vercel.json`, `/api` proxied so the login cookie stays same-site), API on Render (`render.yaml` Blueprint), Postgres on Neon; demo data seeded from a PC; limits and moving to a server later.
- `MIGRATE_ON_START=true` applies the embedded migrations when the API starts (hosts without a release step).

### Changed — API settings
- `REDIS_URL` and `CHROME_URL` are optional: unset or empty turns Redis off (`/readyz` skips it) and PDFs off (503 `pdf_unavailable`). Before, an empty value fell back to localhost.

### Fixed — demo seed
- `go run ./cmd/seed` failed on an empty database ("find user admin@dms.edu.bd: not_found"): the staff seed looked for logins that were created later. Logins are now created first, so a fresh database (e.g. Neon) seeds in one go.

### Added — WEB 9: Timetable
- Routine grid (days × periods, breaks shaded) by section, teacher or room, with the routine PDF; a teacher opens on their own week.
- Drag and drop with dnd-kit (mouse, touch, keyboard) to move a class, plus add / change / move / remove dialogs (the assigned teacher is suggested); the API decides clashes, and a refused move stays put while the slot it aimed at shows each conflict in bn / en from `details.conflicts`.
- Periods and rooms setup. Tests: 10 new Vitest (pages against an in-memory timetable API fake, grid helpers) and a Playwright drag test (free slot moves, busy slot shows the clash).

### Added — Phase 9: Timetable
- Tables `periods` (bell schedule, breaks), `rooms` and `timetable_entries` (day × period × section → subject, teacher, room); permissions `timetable:read` (admin, teacher, accountant, librarian) and `timetable:write` (admin).
- Clash checks for section, teacher and room in one slot: 409 `timetable_clash` with a sentence per conflict ("Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period") and the conflicting entries in `details.conflicts`; unique indexes keep it true under concurrent saves.
- Routines by section, teacher or room (`GET /timetable`), moving a class (`PUT /timetable/entries/{id}`), and a routine PDF (A4 landscape, Bangla font).
- Seed: six periods with a tiffin break, four rooms, a clash-free routine from the teaching assignments. Service and handler tests (testcontainers), openapi with examples, 13 Bruno requests, `docs/modules/timetable.md`.

### Fixed — API: fee statement details
- `GET /fees/statements/{enrollmentId}`: each invoice now comes with its `items` and `payments`, as the `Invoice` schema documents (they were empty). They are loaded with two batch queries for the whole statement.

### Fixed — API: due totals for one student
- `GET /fees/dues?enrollment_id=`: `totals` now follow the enrollment filter. Before, they added up every due in the school while `data` listed only that student's invoices.

### Fixed — dev setup: frontend port
- `backend/.env.example`, the config defaults and `docker-compose.yml` point `FRONTEND_ORIGINS` / `FRONTEND_URL` at the web dev server's real port, 15173 (was 5173). A fresh copy of `.env.example` now passes CORS, and password-reset links open the app.

### Fixed — API: student import counts
- `POST /students/import`: `valid_rows` now counts the rows without errors (the dry-run preview and the 422 details), as `openapi.yaml` documents. Before, it was 0 whenever any row failed. A file with errors is still not imported.

### Added — API: collection report CSV
- `GET /fees/collections?format=csv`: the collection report as an Excel-friendly CSV (UTF-8 BOM, Dhaka times, plain decimal taka, TOTAL row), named `collections-<from>-to-<to>.csv`. Unit and handler tests, openapi example, Bruno request.

## [web-v1.0.0] — Web MVP

The React dashboard for the MVP: auth, academics, students, staff, attendance, exams, fees, notices and dashboards against API v1.0.0.

### Added — WEB 8: Notices and role dashboards
- Notices: managers (`notices:write`) list every notice by state (showing / scheduled / expired), write and edit them (title, text, roles, class / section, show from / until in Dhaka time, pin), attach PDF / JPEG / PNG files (up to 5, 5 MB), download and remove them, delete; everyone else gets their notice board.
- Dashboard at `/` by role, all numbers from the API: admin (students, staff, teachers, exams, today's attendance with sections marked, fees this month / outstanding / collected today and this month, today's payments, notices); teacher (own sections with today's attendance and a "Mark attendance" link, exams open for marks, subjects, notices); accountant (fee snapshot, counter shortcuts, today's payments, notices); others the notice board. Saving attendance, taking a payment or changing a notice refreshes the dashboard.
- Playwright: the whole MVP in one walk (sign in → dashboard → notice → attendance → marks and publish → fee and receipt → sign out) on desktop and Pixel 7. Tests: 10 new Vitest (notices against an in-memory API fake, dashboards, Dhaka datetime inputs).

### Fixed — WEB 8
- Phones: choosing a page in the sidebar now closes the sidebar sheet; before, it stayed open over the new page.

### Added — web: collections for Excel
- Collections page: "Download for Excel (CSV)" saves the API's CSV for the chosen range under its filename; errors show their own message.

### Added — WEB 7: Fees
- Collect-fee counter: search a student → statement and dues (oldest first, invoice lines and payments on demand) → pay one invoice (taka input with Bangla digits and commas, partial allowed, inline "more than the due" check, cash / bank with reference) → receipt with PDF download; each step in the URL.
- Discount / waiver and cancel (with audited reasons) for `fees:waive`; a settled-elsewhere invoice (`invoice_closed`) refreshes the dues.
- Due list with month / class / section filters, server pagination and the API's totals; collection report for a date range (totals, cash / bank, per day, payments with receipt PDFs).
- Fee setup: fee heads, amounts per class (monthly / yearly), generate a month's invoices; student profile "Fees" tab.
- `parseTaka` / `takaInput` (integer poisha, no floats). Tests: 14 new Vitest (pages against an in-memory fees API fake, money parsing) and a Playwright counter flow; checked against the real API without saving.

### Added — WEB 6: Exams
- Exam list per year and class; setup wizard: details (class, name, dates) → subjects and marks schemes (dialog with inline pass ≤ full checks, `exam_has_marks` explained) → review.
- Spreadsheet-like marks grid per subject and section: Enter / arrows / Esc, Bangla digits, inline full-marks validation, below-pass marks in red, Absent; per-row autosave (one-row PUT when the row is left) with saving / saved / error + Retry per row; unsaved-row leave guard; teachers' own subjects first, others and published exams read-only.
- Publish with the API's `marks_missing` counts per subject and "Publish anyway"; unlock with an audited reason; delete a draft.
- Merit list per section and per-student marksheet (GPA, grades, positions and failed parts only from the API), marksheet PDF download, student profile "Results" tab.
- Tests: 22 new Vitest (pages against an in-memory exams API fake, grid logic) and a Playwright marks-entry → publish flow; checked against the real API without saving.

### Fixed — WEB 6
- File downloads (attendance CSV, student documents, import template, marksheet PDF) now show the API's error message (e.g. 403, `pdf_unavailable`) instead of a generic server error.

### Changed — web dev tools
- Dev only: the router and query devtools are off by default (their floating buttons covered the logo, the sidebar and the Save buttons); `VITE_DEVTOOLS=true` in `frontend/.env.local` turns them on.

### Added — WEB 5: Attendance
- Register per section and day: all-present default for unmarked students, tap to cycle present / absent / late / leave, keyboard (one tab stop, arrows, P / A / L / V or 1–4, moves to the next student), remarks, screen-reader announcements.
- Sticky bar with live counts, "All present" and Save (whole register); optimistic save with rollback that keeps the changes; unsaved-changes guard on leaving and on switching section / day.
- Teachers see only their sections (`/staff/me`, class-teacher section first); past days read-only for them, editable for admins; future days refused.
- Daily report (per section, not-marked highlighted, links to the register) and monthly report (per student, month picker, CSV download from the API).
- Student profile "Attendance" tab (month totals and days), hidden without `attendance:read`.
- Shared `useMySections`, `formatPercent`; tests: 27 new Vitest (pages against an in-memory attendance API fake, register logic, months) and a Playwright attendance flow; checked against the real API without saving.

### Fixed — WEB 5
- Dev only: the router devtools button covered the Save buttons of the sticky save bars; it is now at the top left.

### Added — WEB 4: Staff
- Staff list with type / status / search filters in the URL; "Add staff" dialog opens the new profile; duplicate employee IDs shown on the field.
- Staff profile: details, subjects taught and class-teacher sections this year; edit (incl. status), delete (explains `staff_has_assignments` up front), "Create login" (`email_taken` on the email field; hidden for support staff and existing logins).
- Teaching assignment matrix per year and class: subject × section grid of teacher selects, batched save per section with its full subject list, rejected cells marked (422 `items[i].staff_id`), unsaved-changes bar and leave guard, read-only without `staff:write`.
- Class teachers page: every section with its class teacher; set / replace (PUT) and remove (DELETE) in one save; other years through the URL.
- Shared `SaveBar` and `LeaveGuard` (also used by the class-subject matrix).
- Tests: 27 new Vitest (pages against an in-memory staff API fake, matrix logic) and a Playwright staff flow (desktop + mobile); checked against the real API without changing data.

### Fixed — WEB 4
- Long form dialogs (staff, student "Edit details") scroll inside on phones; before, Save was below the screen and couldn't be reached.

### Added — WEB 3: Students
- Students list with year / class / section / status / search filters in the URL; teachers' forbidden section filter shows the reason.
- Multi-step admission (student, guardians with sibling search, class / section / roll with next-roll suggestion, review), one request; server errors (`roll_taken`, `guardian_phone_taken` with "use that guardian", duplicate admission no.) mapped back to the right step and field; leave-page guard.
- Student profile with tabs: overview (edit / delete), guardians (add new or existing, make primary, remove), enrollments (history, change section / roll), documents (upload, download with the API filename, delete).
- CSV import: template download, dry-run check with a row error table, all-or-nothing import.
- Promotion screen: pick a section, select students, target year / class / section, keep / sequential / manual rolls.
- Phone validation matches the backend (spaces, dashes, +88 allowed); 17-digit birth registration; shared `SelectField`, `GuardianFields`, `StudentFields`, file-size formatting.

### Fixed
- Router options no longer widen the route tree, so `<Link to>` and `navigate()` are type-checked again (a link to a missing page is a compile error).
- Admission: reaching Review no longer submits the form by itself (button reuse), and Enter in a field means Continue.
- One `<main>` landmark per page (the sidebar inset already is one).
- Leave-page guards read live state (no stale value right after typing); tables mark stale rows while the next page loads.
- Import summary counts rows with problems (the API's `valid_rows` is 0 whenever any row fails).

### Added — WEB 2: Academic settings
- `/academics` with tabs (guarded by `academics:read`, edit actions behind `<Can permission="academics:write">`).
- Academic years: list with status, create / edit (dates checked), set active (confirm), delete (active year hidden; 409 reasons translated).
- Classes & sections: cards by level, add / edit / delete classes and sections, capacity with "no limit".
- Subjects: server pagination and debounced search kept in the URL (bad values fall back), marks dialog for CQ / MCQ / practical with live total and the API's rules.
- Class-subject matrix: checkbox grid with optional-subject mark, roving keyboard focus, batched save per class (a failed class keeps its edits), unsaved-changes guard on navigation and tab close.
- Shared: `FormDialog`, `SearchInput`, `TextField` hints and number ranges, `applyApiErrors` `fieldCodes` (e.g. 409 duplicate -> "already used"), DataTable `hidePagination`.
- Tests: 95 Vitest (pages against an in-memory fake of the academics API, matrix logic) and Playwright academics flow; checked against the real API.
- Tests no longer code-split routes under Vitest (pages load up front), and Testing Library waits up to 5 s.

### Added — WEB 1: Auth
- Access token in memory only; one shared `POST /auth/refresh` for concurrent 401s (tested: 2 and 5 parallel 401s -> one refresh), request replay including POST bodies, session-expiry signal once per failed refresh.
- `/me` in the root `beforeLoad` (silent refresh on page load), `context.me` for all routes; `_app` / `_portal` guards with `?redirect=` back (open-redirect safe); guardians/students routed to the portal.
- Pages: sign in (show/hide password, keyboard friendly), forgot password (same answer whether or not the email exists), reset password from the email link, change password; React Hook Form + Zod with bn/en messages, API field errors mapped to inputs, known error codes translated.
- `<Can>`, `hasPermission`, `requirePermission`, 403 page, permission-filtered sidebar, topbar user menu (name, school, change password, sign out).
- Tests: 66 Vitest (refresh logic, route guards, forms, permissions) and Playwright auth flow (sign in, reload keeps session, sign out, keyboard only, token never in storage); checked by hand against the real Go API.

### Added — WEB 0: Frontend scaffold
- `frontend/`: Vite 8 + React 19 + TypeScript 5.9 strict (`noUncheckedIndexedAccess`), ESLint 10 + Prettier, `@/` alias, `/api` dev proxy to `:8080`; dev server on port 15173 (Windows reserves 5141–5240).
- Tailwind CSS v4 + shadcn/ui (Radix, "nova") with light / dark / system theme (no flash on load); Geist + Noto Sans Bengali.
- TanStack Router (file-based, code-split, typed links) + TanStack Query with router context; devtools in dev only.
- Layouts: `_app` (collapsible sidebar + topbar; sheet on phones), `_auth` (sign-in pages), `_portal` (mobile-first bottom nav); 404 and error pages.
- react-i18next bn/en with a switcher; Bangla is the default; translation keys are type-checked; shadcn strings translated.
- API: `npm run gen:api` (openapi-typescript) → committed `schema.d.ts`; typed openapi-fetch client with `credentials: "include"`; `ApiError` mapping of the error envelope, field errors for forms, network errors as status 0; blob downloads with the `Content-Disposition` filename.
- `lib/format`: taka from integer poisha with lakh grouping (no floats), Asia/Dhaka dates (calendar dates never shifted), Bangla numerals.
- Common components: DataTable (server pagination, skeleton / empty / error-with-retry), PageHeader, EmptyState, ErrorState, ConfirmDialog (async confirm, focus return), MoneyText, DateText; `listSearchSchema` for URL list params.
- Tests: Vitest + Testing Library + MSW (39 tests: formatting in several timezones, API errors, locale key parity, components); Playwright e2e of the shell on the production build (desktop + mobile, no console errors, no horizontal scroll at 360px).
- CI: `.github/workflows/frontend.yml` — gen:api diff check, lint, format check, typecheck, tests, build, e2e.

## [1.0.0] — MVP

### Added — Phase 8: Notices & dashboards
- Tables `notices` (role / class / section targeting, `publish_at`, `expires_at`, pinning) and `notice_attachments`; permissions `notices:read` (admin, teacher, accountant, librarian), `notices:write` and `dashboard:admin` (admin).
- Notice board: one visibility rule in SQL (and its Go mirror) — published, unexpired, role match, and class/section through the staff section scope; notices not meant for the caller are 404. Managers list everything by state.
- Attachments: PDF/JPEG/PNG up to 5 MB, at most 5 per notice, type detected from the bytes.
- Dashboards: `GET /dashboard/admin`, `/dashboard/teacher`, `/dashboard/accountant`, built only from other modules' services (scope rules apply); new schools without an active year still load.
- Fees: `MonthSummary` for dashboards.
- `internal/app`: all module wiring moved out of `cmd/api` so the server and tests share it.
- MVP end-to-end test over HTTP (setup → admission → staff → attendance → exam → fees → notices → dashboards → tenant isolation).
- Seed: five demo notices.

### Added — Phase 7: Fees
- Tables `fee_heads`, `fee_structures`, `invoices`, `invoice_items`, `payments`, `fee_counters`; permissions `fees:read`, `fees:write`, `payments:write` (admin, accountant) and `fees:waive` (admin).
- Fee heads and per-class structures (monthly / yearly), audited.
- Idempotent monthly invoice generation (unique enrollment + month, `ON CONFLICT DO NOTHING`; parallel runs can't double-bill); yearly heads billed once per enrollment.
- Payments with row locking (no overpayment under concurrency), receipt numbers `RCP-YYYY-NNNNNN`, partial payments; discounts/waivers and cancellation (admin, with reason); all audited.
- Due list with totals, collection report by Dhaka day and method, student fee statement.
- A5 Bangla/English money receipt PDF; "paid so far" and "due" are as of the payment, so reprints match.
- `platform/money` (taka formatting with lakh grouping); the Bangla font moved to `platform/pdf` for all PDFs.
- Students module: `DescribeEnrollments`.
- Seed: fee heads, Class 6–10 structures, invoices for last and this month, sample payments.

### Changed
- Local headless Chrome is published on host port 19222 (`CHROME_URL=ws://localhost:19222`); Windows sometimes reserves 9222.

### Added — Phase 6: Exams & results
- Tables `exams`, `exam_subjects`, `marks`, `results` (cached GPA in hundredths, per-subject JSON); permissions `exams:read`, `exams:write`, `marks:write`, `exams:publish`.
- Pure GPA engine (`exams/gpa`): 5.00 scale, part-wise pass marks, compulsory F → 0.00, optional subject bonus above 2.00, cap at 5.00, half-up rounding; table-driven tests.
- Exams copy class subjects and schemes; marks grid per subject/section; marks entry by the assigned teacher only, every change audited.
- Publish (results + merit per section, locks marks, blocks on missing marks unless `allow_missing`), audited unlock.
- Merit list, marksheet JSON, Bangla/English marksheet PDF via headless Chrome with embedded Noto Sans Bengali; student results for the profile tab.
- `platform/pdf` (chromedp), `CHROME_URL` config, CI headless-shell service; auth `CurrentSchool`.
- Seed: Class 6 Half Yearly published, Class 9 Half Yearly draft with marks.

### Added — Phase 5: Attendance
- Table `student_attendance` (one row per enrollment per day) and permissions `attendance:read`, `attendance:write`, `attendance:edit_past`.
- Section register and whole-section marking in one request; same-day edits for teachers, past-day edits only with `attendance:edit_past` and audited (before/after per changed student).
- Daily section summary, monthly per-student report with CSV export, per-student history.
- `attendance.Percentage`: (present + late) / (marked − leave), 2 decimals, table-driven tests.
- Teachers restricted to their own sections (staff section scope).
- Students module: `ListRoster` for registers.
- Seed: last 10 school days of attendance for Dhaka Model School.

### Added — Phase 4: Teachers & staff
- Tables: `staff` (optional linked login), `teacher_subject_assignments` (one teacher per subject/section/year), `class_teachers`.
- Permissions `staff:read`, `staff:write` and `sections:all`.
- Staff CRUD, `POST /staff/{id}/account` (login with role from staff type), `GET /staff/me` ("my classes").
- Teacher assignments: create/delete, list with filters, replace a section's subject→teacher matrix in one transaction.
- Class teachers per section per year.
- Section scope enforced in services: teachers only see students of their own sections (403/404 otherwise); `CanTeachSubject` for later phases.
- Academics refuses to delete sections that have assignments or a class teacher.
- Auth `FindUserByEmail` (tenant scoped); `testutil.AsUser`.
- Seed: 6 staff, 7 assignments, 3 class teachers.

### Fixed
- Validation error paths no longer include embedded Go struct names (e.g. `staffBody.employee_code` → `employee_code`).

### Added — Phase 3: Students, guardians, enrollments
- Tables: `students`, `student_code_counters`, `guardians` (phone unique per school), `student_guardians` (one primary), `enrollments` (unique per student/year, roll unique per year/section), `student_documents`.
- Permissions `students:read` / `students:write`.
- Admission endpoint creating student + guardians + enrollment in one transaction; auto admission numbers (`20260001`).
- Student list with year/class/section/status/search filters and class/section names; full profile.
- Guardian search, update, link/unlink, primary switch; siblings share guardians.
- Enrollment section/roll change; promotion with `keep` / `sequential` / `manual` rolls (all-or-nothing).
- CSV import with row-level errors, dry run and template download.
- Document upload/download/delete (PDF/JPEG/PNG ≤ 5 MB, type sniffed from bytes) via new `platform/storage` (local disk, `STORAGE_DIR`).
- Academics now refuses to delete sections/years that have enrollments (`UsageChecker`).
- `testutil.DoRaw`, `testutil.Multipart`, `testutil.SchoolIDFrom`.
- Seed: 7 demo students incl. a sibling pair.

### Fixed
- `wrap()` in the academics module returned a non-nil error for a nil input.

### Added — Phase 2: Academic setup
- Tables: `academic_years` (one active per school via partial unique index), `classes` (with `numeric_level`), `sections`, `subjects` (CQ/MCQ/practical full + pass marks with DB checks), `class_subjects` (with `is_optional`, `display_order`).
- Permissions `academics:read` / `academics:write` mapped to system roles.
- CRUD endpoints for academic years, classes, sections and subjects; `POST /academic-years/{id}/activate`; `GET /academic-years/active`; `GET/PUT /classes/{id}/subjects` (atomic replace).
- `httpx.Date` (YYYY-MM-DD JSON dates) and `httpx.PathUUID`.
- `testutil.NewAPI` (router + fake principals for module HTTP tests), `testutil.CreateSchool`, `testutil.SchoolCtx`.
- Seed: 2026 active year, Classes 6–10 with sections and SSC-style subjects for Dhaka Model School.

### Removed
- Thunder Client collection (the free tier can't import collections). Use Swagger UI at `/docs` or the Bruno collection.

### Added — Phase 1: Auth, RBAC, tenants, audit
- Tables: `schools`, `users`, `permissions`, `roles`, `role_permissions`, `user_roles`, `refresh_tokens`, `password_reset_tokens`, `audit_logs` (append-only via trigger).
- Built-in system roles (super_admin, school_admin, teacher, student, guardian, accountant, librarian) and Phase 1 permissions seeded by migration.
- Endpoints: `POST /api/v1/auth/{login,refresh,logout,forgot-password,reset-password,change-password}`, `GET /api/v1/me`.
- JWT access tokens (15 min) + rotating refresh tokens in an httpOnly, SameSite=Lax cookie with reuse detection.
- `platform/auth`: password hashing, token issuer, `Authenticate` and `RequirePermission` middleware.
- `platform/tenant`: school ID from the verified token only; `platform/audit`: transactional `Record` helper.
- `httpx.WithRequestMeta` (client IP, user agent, request ID for audit and sessions).
- Seed: two demo schools with admin, teacher and accountant users.
- Tests: tenant isolation, token rotation/reuse/concurrency, password flows, permission checks, HTTP end-to-end.
- Thunder Client and Bruno requests for every auth endpoint.

### Added — Phase 0: Backend scaffold
- Go module layout: `cmd/api`, `cmd/seed`, `internal/platform/{config,logger,db,httpx,server,testutil}`, `migrations`, `api`.
- Env-based config, slog logger (text in dev, JSON otherwise), pgx pool, chi router, graceful shutdown.
- `/healthz` (liveness) and `/readyz` (Postgres + Redis readiness), `/api/v1/ping`.
- Middleware: request ID, request logging, panic recovery (JSON 500), CORS with exact origins + credentials, timeout.
- `httpx`: standard error envelope, `AppError`, pagination (`ParsePage`, `ListResponse[T]`), strict JSON decode + validation with field-level details.
- Migration `000001_init`: `citext` extension and `set_updated_at()` trigger function.
- Makefile (run, dev, build, test, lint, fmt, sqlc, migrate-up/down/create, seed), air live reload, golangci-lint v2 config.
- Multi-stage Dockerfile (distroless, non-root); docker-compose with Postgres, Redis, headless-shell and the API.
- OpenAPI 3.1 skeleton; Swagger UI at `/docs` only when `APP_ENV=dev`.
- Bruno collection and a Thunder Client (Postman-format) collection.
- GitHub Actions: build, vet, race tests with testcontainers, tidy check, golangci-lint, docker build.
