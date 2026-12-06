# Student panel (Student S1)

What a logged-in student sees: their dashboard, profile, attendance and class routine.
Code: `backend/internal/modules/studentportal/`.

The module **owns no tables**. It reads the students, academics, attendance, timetable, notices and events modules
through consumer-side interfaces (`deps.go`), like the dashboard module.

## Security model

- Every route needs `portal:student` (migration 15; only the system `student` role has it). Staff and admins get 403.
- **No route takes an id.** The student is found from the login (`students.user_id` = the token's user), so changing a
  URL, a query parameter or a body can never reach another student. Extra query parameters are ignored.
- Students have no `students:*`, `attendance:*`, `exams:*`, `fees:*` or settings permissions, so the office
  endpoints refuse them (403) and nothing here writes anything.
- `studentportal.Scope` (used by the students and notices services) gives a student exactly one section — their
  own active-year enrollment's — and delegates to the staff scope for everyone else. So the notice board shows a
  student school-wide notices and those for their class or section only. A guardian (Parents panel) gets the
  sections of their linked children who are enrolled this year.
- A student photo (`GET /students/{id}/photo`) opens for the student themself or for staff with `students:read`
  in scope; anyone else gets 404.

## Endpoints (all under `/api/v1`, permission `portal:student`)

| Method | Path | Shows |
|---|---|---|
| GET | `/student/me` | own record (no birth registration number, documents or guardians' NID), active-year `enrollment` (class, section, roll, session), guardians, all enrollments |
| GET | `/student/attendance[?month=YYYY-MM]` | the month's days with status and remarks, the month's counts (`summary`) and the academic year so far (`year`); 422 if `month` is not `YYYY-MM` |
| GET | `/student/routine` | the section's week routine (days, periods, entries), `today` (day code), `today_classes`, `next_class` |
| GET | `/student/dashboard` | `student` (name, ID, photo flag), `enrollment`, `attendance_month`, `attendance_year`, `today_classes`, `next_class`, 5 `notices` (their board), 5 `upcoming_events` |

Errors: 404 `not_student` (the login has no student record); 404 `not_enrolled` from attendance and routine without
an active-year enrollment. The dashboard and profile still answer when not enrolled (`enrollment: null`).

## Rules

- "Today" and "now" are Asia/Dhaka.
- Counted ranges are clipped to the academic year and to today: a future month or one before the year has no range
  (`from`/`to` null, zero counts).
- `marked` = days with a record ("total classes"); percentage = (present + late) / (marked − leave), `null` when
  nothing is marked (`attendance.Percentage`).
- Today's classes and the next class use `timetable.TodayAndNext`, shared with the teacher dashboard. No routine
  (no periods yet) leaves them empty on the dashboard.

## Logins

The office creates one with `POST /students/{id}/account` (see [students.md](students.md)). Seed:
`student@dms.edu.bd` / `Student@12345` (Rafiq Islam, Class 6-A roll 1).

## Reuse by the Parents panel

The pages are built for a `Subject` (`ProfileOf`, `AttendanceOf`, `RoutineOf`, `DashboardOf`): the logged-in
student (`Profile`, `Attendance`... use the login), or one of a guardian's children (`parentportal` passes
functions that check the link). The response mappers (`ToProfileResponse`, ...) are exported so both panels answer
with the same shapes. The dashboard has `today_status` (today's attendance, null when not marked).

## Later phases

S2: exams & results, fees & payments, notice board page. S3: assignments, study materials, messages, downloadable
reports.
