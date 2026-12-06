# Parents panel (Parent P1)

What a logged-in parent (guardian) sees: their own details, their linked children, and each child's profile,
attendance, class routine and dashboard. Code: `backend/internal/modules/parentportal/`.

The module **owns no tables**. It asks the students module who the guardian and their children are, and builds each
child's pages with the Student panel service (`studentportal.Service.*Of`), so a parent sees exactly what their child
sees.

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

## Endpoints (all under `/api/v1`, permission `portal:guardian`)

| Method | Path | Shows |
|---|---|---|
| GET | `/parent/me` | the guardian (name, phone, email, occupation, address; no NID) and `children` (name, ID, photo flag, status, relation, primary contact, this year's enrollment) |
| GET | `/parent/dashboard[?student_id=]` | `guardian`, `children` (child switcher), `student_id` and `child`: that child's Student panel dashboard (today's status, this month and this year, today's classes and the next one, notices, upcoming events). Default child: the first by name; `child` is null without linked children. 422 if `student_id` is not a UUID. |
| GET | `/parent/children/{id}` | the child's profile (same as `/student/me`) |
| GET | `/parent/children/{id}/attendance[?month=YYYY-MM]` | the child's month and year so far (same as `/student/attendance`) |
| GET | `/parent/children/{id}/routine` | the child's section routine (same as `/student/routine`) |

Errors: 404 `not_guardian` (the login has no guardian record); 404 `student_not_found` (not their child); 404
`not_enrolled` from attendance and routine when the child has no enrollment this year.

## Logins

The office creates one with `POST /guardians/{id}/account` (`students:write`, see [students.md](students.md)); the
login's phone is the guardian's phone. Seed: `parent@dms.edu.bd` / `Parent@12345` (Jamal Islam, father of Rafiq in
6-A and Sumaiya in 9-A).

## Later phases

P2: exam schedule, results, assignments, study materials. P3: notice board page, notifications, parent–teacher
communication. P4: online fee payment, progress reports, leave applications.
