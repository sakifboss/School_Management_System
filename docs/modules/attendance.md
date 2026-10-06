# Attendance module (Phase 5)

Daily student attendance. Code: `backend/internal/modules/attendance/`.

## Table

`student_attendance`: `enrollment_id` (never `student_id`, CLAUDE.md rule 5), `date`,
`status` (present / absent / late / leave), `remarks`, `marked_by`.
**One row per enrollment per day** (unique index). `academic_year_id` and
`section_id` are copied from the enrollment so reports group by section without
reading the students module's tables.

## Endpoints (all under `/api/v1/attendance`)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/sections/{sectionId}?date=` | read | Register: every active student in roll order, `status` null if unmarked, `editable` flag |
| PUT | `/sections/{sectionId}` | write (+ edit_past for past days) | `{date?, records: [{enrollment_id, status, remarks?}]}` |
| GET | `/reports/daily?date=&class_id=` | read | Per section: enrolled, present, absent, late, leave, unmarked, % |
| GET | `/reports/monthly?section_id=&month=YYYY-MM&format=csv` | read | Per student totals; CSV download |
| GET | `/enrollments/{id}?from=&to=` | read | One student's days (profile tab) |

`date` defaults to **today in Asia/Dhaka**.

Permissions: `attendance:read` + `attendance:write` (school_admin, teacher), `attendance:edit_past` (school_admin).

## Rules

| When | Who may save |
|---|---|
| Today | anyone with `attendance:write` **assigned to the section** (staff section scope) |
| A past day | also needs `attendance:edit_past`; every save writes **one audit row** (`attendance.edit_past`) listing only the students whose status changed, before → after |
| Future | nobody (422) |
| Outside the active academic year | nobody (422) |

- Records must be active enrollments of that section; duplicates and unknown statuses → 422.
- Saving locks the section's rows for the day (`SELECT … FOR UPDATE`) so concurrent saves can't corrupt the audit "before" values.
- System callers without a principal (seed) may write past days and are not audited (initial data, not edits).
- Teachers only see/mark their own sections: other sections → 403 `section_not_assigned`; other students' history → 404; the daily report only lists their sections.

## Percentage

```
percentage = (present + late) / (marked days - leave) * 100   (2 decimals, half away from zero)
```

- Late counts as attended; approved leave is neutral (removed from the denominator).
- `null` when there is nothing to measure (no marked days, or all leave).
- Implemented once as the pure function `attendance.Percentage(Counts)` with table-driven tests (`calc_test.go`); every report and the CSV use it.

## Seed (Dhaka Model School)

The last 10 school days before today (Friday/Saturday skipped) are marked for 6-A, 6-B and 9-A with a mix of
absences, lates and a two-day leave for roll 3. **Today is left unmarked** so the register can be tried.
