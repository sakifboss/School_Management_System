# Timetable module (Phase 9)

The class routine: the school's bell schedule (periods), rooms, and classes placed in day × period slots, with
clash checks that name the conflict, views by section, teacher and room, and a PDF.
Code: `backend/internal/modules/timetable/`.

## Tables

| Table | Notes |
|---|---|
| `periods` | `name` (unique per school, ignoring case), `start_minute` / `end_minute` (minutes after midnight, Dhaka; the API speaks `HH:MM`), `is_break` (tiffin: no classes). Soft delete. |
| `rooms` | `name` (unique, ignoring case), optional `capacity`. Soft delete. |
| `timetable_entries` | `academic_year_id`, `day` (`sat` … `fri`), `period_id`, `section_id`, `subject_id`, `staff_id`, optional `room_id`. Routine settings, so deleted for real (moving a class updates its slot). |

Unique indexes per school + year + day + period: one row per **section**, per **teacher** (`staff_id`) and per
**room** (when set). The service checks first so it can explain the clash; the indexes keep it true when two people
save at the same moment (a unique violation is turned into the same `timetable_clash` answer).

## Rules

- The subject must be one of the section's class subjects; the teacher an **active** staff member of type teacher
  (or admin, e.g. the head teacher); the period not a break; the room one of the school's.
- **Clashes** (409 `timetable_clash`): for each entry already in the slot that shares the section, the teacher or
  the room, one conflict with `kind`, a sentence and the entry. The error message joins the sentences, e.g.
  "Karim Hossain already teaches Class 6 · B (Mathematics) on Sunday, 2nd period".
- **Moving** (`PUT /timetable/entries/{id}`) runs the same checks with the entry itself left out, and keeps the
  entry's academic year.
- A period with classes can't be deleted or turned into a break, and a room in use can't be deleted
  (`period_in_use`, `room_in_use`).
- Everything is per school (`school_id` from the auth context); another school's ids are "not found".
- `timetable:read`: admin, teacher, accountant, librarian. `timetable:write`: admin.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/periods` | timetable:read / timetable:write |
| PUT / DELETE | `/periods/{id}` | timetable:write |
| GET / POST | `/rooms` | timetable:read / timetable:write |
| PUT / DELETE | `/rooms/{id}` | timetable:write |
| GET | `/timetable?section_id=` \| `staff_id=` \| `room_id=` (`&academic_year_id=`) | timetable:read |
| GET | `/timetable/pdf?…` (same query) | timetable:read |
| POST | `/timetable/entries` | timetable:write |
| PUT / DELETE | `/timetable/entries/{id}` | timetable:write |

A view returns `kind` (section / teacher / room), its `name`, `days` (Saturday to Thursday, plus Friday when a class
is set on Friday), `periods` (the columns, by time) and `entries` (day order, then time).

## Routine PDF

`GET /timetable/pdf` renders `templates/routine.html` (A4 landscape, embedded Noto Sans Bengali) with headless
Chrome: one row per day, one column per period, breaks shaded. The filename follows the routine:
`routine-class-6-a.pdf`, `routine-karim-hossain.pdf`. 503 `pdf_unavailable` without `CHROME_URL`.

## Seed (Dhaka Model School)

Six periods from 08:00 with a tiffin break after the 3rd, rooms 101 / 102 / 201 and Science Lab, and a clash-free
routine built from the teaching assignments: each assigned subject three times a week in its section's home room
(6A → 101, 6B → 102, 9A → 201).

## Tests

`service_test.go` / `handler_test.go` (testcontainers Postgres): every clash kind and two at once, moving, field
validation, in-use periods / rooms, tenant isolation, the three views, the PDF HTML and filename, 503 without a
renderer, permissions, and six concurrent saves of one slot (exactly one wins, the rest get `timetable_clash`).
