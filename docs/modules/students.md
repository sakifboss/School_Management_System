# Students module (Phase 3)

Owns **students, guardians, enrollments and student documents**.
Code: `backend/internal/modules/students/`.

## Tables

| Table | Notes |
|---|---|
| `students` | Personal data. `student_code` (admission number) unique per school; generated as `<year><0001>` from a per-school counter when not given. `status`: active / transferred / graduated / dropped. Soft delete. |
| `student_code_counters` | `(school_id, year) -> last_value`, bumped atomically with `INSERT ... ON CONFLICT DO UPDATE`. |
| `guardians` | Phone unique per school, normalized to `01XXXXXXXXX`, so siblings share one guardian record. |
| `student_guardians` | `relation`, `is_primary`. A partial unique index allows exactly one primary per student (the SMS contact). |
| `enrollments` | **The only link between a student and a class** (student + year + class + section + roll). Unique per (student, year) and roll unique per (year, section). `promoted_from_id` chains years together. Attendance, results and fees will reference `enrollments.id`. |
| `students.user_id`, `students.photo_key` | Student panel S1 (migration 15): the student's login (unique per school) and their photo's storage key. |
| `guardians.user_id` | Parents panel P1 (migration 16): the guardian's login (unique per school). |
| `student_documents` | Metadata of uploaded files; bytes live in `platform/storage` (local disk under `STORAGE_DIR`). |

## Endpoints (all under `/api/v1`)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/students` | read | Filters: `academic_year_id` (default active), `class_id`, `section_id`, `status`, `q`. Roll order when a section is chosen. |
| POST | `/students/admissions` | write | Student + guardians + enrollment in **one transaction** |
| POST | `/students/import` | write | multipart CSV; `?dry_run=true` |
| GET | `/students/import/template` | read | CSV template download |
| GET / PUT / DELETE | `/students/{id}` | read / write / write | GET = full profile |
| POST | `/students/{id}/guardians` | write | Link existing (`guardian_id`) or new (`guardian`) |
| DELETE | `/students/{id}/guardians/{guardianId}` | write | Last guardian can't be removed |
| PUT | `/students/{id}/guardians/{guardianId}/primary` | write | |
| POST | `/students/{id}/documents` | write | multipart `file` + `kind`; PDF/JPEG/PNG ≤ 5 MB |
| GET / DELETE | `/students/{id}/documents/{docId}` | read / write | GET downloads with `Content-Disposition` |
| POST | `/students/{id}/account` | write | Student panel S1: a login with the `student` role for an active student. 409 `account_exists` / `email_taken`. Audit `student.account_create`. |
| GET | `/students/{id}/photo` | read + scope, or the student themself | Image bytes. Anyone else gets 404 (never 403), so the URL reveals nothing. |
| PUT / DELETE | `/students/{id}/photo` | write | multipart `file`; JPEG/PNG/WebP ≤ 2 MB, type sniffed from the bytes; a new key per upload. |
| GET | `/guardians` (`?q=`) | read | Search by name or phone |
| GET / PUT | `/guardians/{id}` | read / write | GET includes linked students |
| POST | `/guardians/{id}/account` | write | Parents panel P1: a login with the `guardian` role. 409 `account_exists` / `email_taken`. Audit `guardian.account_create`. |
| GET / PUT | `/enrollments/{id}` | read / write | PUT changes section (same class) and roll |
| POST | `/enrollments/promote` | write | See below |

Permissions: `students:read` (school_admin, teacher, accountant, librarian), `students:write` (school_admin).
Student responses carry `has_login` and `has_photo`; guardian responses carry `has_login`.

## Admission

```json
{
  "student": { "full_name": "Nusrat Jahan", "gender": "female" },
  "guardians": [
    { "guardian": { "full_name": "Abdul Karim", "phone": "01755000001" }, "relation": "father" }
  ],
  "enrollment": { "class_id": "...", "section_id": "...", "roll": 4 }
}
```

- Year, class and section are verified through the **academics service** (never by joining its tables). The section must belong to the class.
- A new guardian whose phone already exists → 409 `guardian_phone_taken` with `existing_guardian_id`; resend with `{"guardian_id": "..."}` to link the sibling's guardian.
- Roll clash → 409 `roll_taken`; the whole admission rolls back (no orphan student or guardian).

## CSV import

Columns (header row, any order; class and section by **name**):
`full_name, gender, class, section, roll, guardian_name, guardian_phone` (required) and
`student_code, full_name_bn, date_of_birth, blood_group, religion, birth_registration_no, phone, present_address, admission_date, guardian_relation` (optional).

- Every row is validated first: required fields, gender, dates, BD phone, class/section exist, roll free in the DB **and** not repeated in the file, admission numbers unique.
- Any error → nothing is written; every error is returned as `{row, field, message}` (row = spreadsheet row, header = 1). Real import answers 422 `import_failed`; `dry_run=true` answers 200 with the same list.
- Guardians are **reused by phone** (existing in DB or earlier in the same file).
- Max 2000 rows; UTF-8 (Excel's BOM is fine).

## Promotion

```json
{ "to_academic_year_id": "...", "to_section_id": "...", "roll_mode": "sequential",
  "items": [{ "enrollment_id": "..." }, { "enrollment_id": "..." }] }
```

- All items: active enrollments of the same class and year; target year must differ.
- `to_class_id` defaults to the next class by `numeric_level`; pass the same class to repeat a year. The last class has no default.
- `roll_mode`: `keep` (last year's roll), `sequential` (1, 2, 3… in item order, skipping taken rolls), `manual` (each item's `roll`).
- Collisions with existing rolls or between items → 409 before anything is written; students already enrolled in the target year → 409 `already_enrolled`.
- All-or-nothing; old enrollments become `promoted` and new ones carry `promoted_from_id`.

## Cross-module

- Uses `academics.Service` through a small consumer-side interface (`students.Academics`).
- Implements `academics.UsageChecker`: academics refuses to delete a section (`section_in_use`) or an academic year (`academic_year_in_use`) that has enrollments. `main.go` wires the two services with closures.

## Student self-service (Student panel S1)

`CurrentStudent`, `MyProfile` and `MyEnrollment` find the student from the login (`auth` principal → `students.user_id`),
never from an id in the request. `MyEnrollment` is the active year's enrollment (404 `not_enrolled` without one); the
login without a student record gets 404 `not_student`. These back the `studentportal` module
([studentportal.md](studentportal.md)).

## Guardian self-service (Parents panel P1)

`CurrentGuardian` finds the guardian from the login (404 `not_guardian`); `MyChildren` lists the students linked to
them in `student_guardians`, with this year's enrollment. `ChildProfile` and `ChildEnrollment` take a child id but
first check the link (`IsGuardianOf`): a student who isn't theirs gets 404 `student_not_found`, the same as one that
doesn't exist. `OpenPhoto` also lets a guardian see their children's photos. These back the `parentportal` module
([parentportal.md](parentportal.md)).

## Seed (Dhaka Model School)

7 students: Class 6-A rolls 1–3, Class 6-B rolls 1–2, Class 9-A rolls 1–2. Rafiq (6-A) and Sumaiya (9-A) are siblings sharing guardian Jamal Islam (01711000101).

Rafiq Islam (6-A roll 1) has the demo student login `student@dms.edu.bd` / `Student@12345` (Student panel).
Jamal Islam (father of Rafiq and Sumaiya) has the demo parent login `parent@dms.edu.bd` / `Parent@12345` (Parents panel).
