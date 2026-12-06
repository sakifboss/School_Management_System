# Parents panel (Parent P1 + P2)

What a logged-in parent (guardian) sees: their own details, their linked children, and each child's profile,
attendance, class routine, exam results, fees and dashboard, plus the notice board. Code: `backend/internal/modules/parentportal/`.

The module **owns no tables**. It asks the students module who the guardian and their children are, and builds each
child's pages with the Student panel service (`studentportal.Service.*Of`), so a parent sees exactly what their child
sees. Results come from the exams module, fees from the fees module and the board from the notices module, through
their service interfaces; the JSON shapes are the same as the office's (`exams.MarksheetResponse`,
`fees.InvoiceResponse`, `notices.NoticeResponse`).

## Security model

- Every route needs `portal:guardian` (migration 16; only the system `guardian` role has it). Students, teachers and
  admins get 403; guardians have no `students:*`, `attendance:*`, `exams:*`, `fees:*` or settings permissions, so
  the office endpoints refuse them and nothing here writes.
- The guardian is found from the login (`guardians.user_id`). A child id in a URL (or `?student_id=`) is accepted
  only when `student_guardians` links that child to this guardian; any other id, existing or not, gets the same 404
  `student_not_found`, so changing a URL can neither reach nor reveal another student. Unlinking a guardian from a
  child takes effect at once.
- The section scope of a guardian is their enrolled children's sections (`studentportal.Scope`), so the notice board
  shows school-wide notices, guardian-only notices and those of their children's classes and sections.
- `GET /students/{id}/photo` opens for a guardian's own children only (404 otherwise).
- Results and fees never take an enrollment id from the request: results use the verified child's active-year
  enrollment, fees every enrollment of that child (`students.ChildProfile`). A draft or unknown exam gets 404
  `result_not_found`, so a parent only ever sees published results. A receipt is served only when the payment is on
  one of that child's invoices (404 `payment_not_found` otherwise).
- Notices and their files go through the notices module's own visibility rules (`GetNotice` / `OpenAttachment`):
  a notice not on the guardian's board gets 404.

## Endpoints (all under `/api/v1`, permission `portal:guardian`)

| Method | Path | Shows |
|---|---|---|
| GET | `/parent/me` | the guardian (name, phone, email, occupation, address; no NID) and `children` (name, ID, photo flag, status, relation, primary contact, this year's enrollment) |
| GET | `/parent/dashboard[?student_id=]` | `guardian`, `children` (child switcher), `student_id` and `child`: that child's Student panel dashboard (today's status, this month and this year, today's classes and the next one, notices, upcoming events). Default child: the first by name; `child` is null without linked children. 422 if `student_id` is not a UUID. |
| GET | `/parent/children/{id}` | the child's profile (same as `/student/me`) |
| GET | `/parent/children/{id}/attendance[?month=YYYY-MM]` | the child's month and year so far (same as `/student/attendance`) |
| GET | `/parent/children/{id}/routine` | the child's section routine (same as `/student/routine`) |
| GET | `/parent/children/{id}/results` | `enrollment` (this year) and `results`: each published exam with total, GPA, letter grade, pass/fail and merit position |
| GET | `/parent/children/{id}/results/{examId}` | the marksheet: subject parts (CQ / MCQ / practical), grade points, GPA, merit position of section size |
| GET | `/parent/children/{id}/results/{examId}/marksheet.pdf` | the marksheet PDF (503 `pdf_unavailable` without Chrome) |
| GET | `/parent/children/{id}/fees` | `billed`, `discount`, `paid`, `due` and `overdue_poisha` over all enrollments, and `years`: per enrollment its totals and invoices (lines and payments). Overdue = still owed after an invoice's due date. Cancelled invoices are listed but not counted. |
| GET | `/parent/children/{id}/payments/{paymentId}/receipt.pdf` | a payment receipt PDF |
| GET | `/parent/notices[?page=&page_size=]` | the board, paged: active notices for everyone, for guardians and for the children's classes / sections; pinned first |
| GET | `/parent/notices/{id}` | one notice with its attachments |
| GET | `/parent/notices/{id}/attachments/{attachmentId}` | download a notice file |

Errors: 404 `not_guardian` (the login has no guardian record); 404 `student_not_found` (not their child); 404
`not_enrolled` from attendance, routine and results when the child has no enrollment this year; 404
`result_not_found`, `payment_not_found`, `notice_not_found`, `attachment_not_found` as above.

## Logins

The office creates one with `POST /guardians/{id}/account` (`students:write`, see [students.md](students.md)); the
login's phone is the guardian's phone. Seed: `parent@dms.edu.bd` / `Parent@12345` (Jamal Islam, father of Rafiq in
6-A and Sumaiya in 9-A).

## Manual test (Bruno, `api/bruno/parent-panel/`)

1. Log in as `parent@dms.edu.bd` / `Parent@12345`, run **my-guardian-profile** and copy Rafiq's id into `studentId`.
2. **my-child-results**: Half Yearly (published by the seed) with GPA and grade; copy its `exam_id` into `examId`,
   run **my-child-marksheet**. Sumaiya (Class 9) has none yet: her exam is a draft.
3. **my-child-fees**: last month paid, this month due (overdue after the 10th); copy a payment id into `paymentId` and
   run **my-child-receipt-pdf** (needs Chrome, otherwise 503).
4. **parent-notices**: Sports Day, the monthly fee notice for guardians and Class 9's SSC notice (Sumaiya); the
   teachers-only notice is not there.
5. Put another student's id in `studentId`: every child route answers 404 `student_not_found`.

## Later phases

P3: assignments (needs a new assignments module: teachers set work, mark each student's status). Later: exam
schedule, study materials, notifications, parent–teacher messages, online fee payment, progress reports, leave
applications.
