# Academics module (Phase 2)

Owns the academic structure of a school. Code: `backend/internal/modules/academics/`.

## Tables

| Table | Notes |
|---|---|
| `academic_years` | `name`, `start_date`, `end_date`, `is_active`. Partial unique index guarantees **at most one active year per school**. |
| `classes` | `name` + `numeric_level` (Play = -2, Nursery = -1, KG = 0, Class N = N). Level orders classes and will drive promotion in Phase 3. Both unique per school. |
| `sections` | Belong to a class; name unique within the class; optional `capacity`. |
| `subjects` | `code` (unique per school), English + Bangla name, CQ / MCQ / Practical full and pass marks. A part the subject lacks is 0/0. DB checks: `0 <= pass <= full`, total full > 0. |
| `class_subjects` | Which subjects a class studies, with `is_optional` and `display_order`. |

All tables carry `school_id`; every query filters by it. Soft delete on years, classes, sections and subjects (names/codes can be reused after delete).

**Why `is_optional` is on `class_subjects`, not `subjects`:** the same subject can be compulsory in one class and the optional 4th subject in another (Higher Math in Class 9–10).

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/academic-years` | read / write |
| GET | `/academic-years/active` | read |
| GET / PUT / DELETE | `/academic-years/{id}` | read / write / write |
| POST | `/academic-years/{id}/activate` | write |
| GET / POST | `/classes` | read / write |
| GET / PUT / DELETE | `/classes/{id}` | read / write / write |
| GET / POST | `/classes/{id}/sections` | read / write |
| GET / PUT | `/classes/{id}/subjects` | read / write (PUT replaces the whole list) |
| GET / PUT / DELETE | `/sections/{id}` | read / write / write |
| GET / POST | `/subjects` (`?q=` search) | read / write |
| GET / PUT / DELETE | `/subjects/{id}` | read / write / write |

Permissions: `academics:read` (school_admin, teacher, accountant, librarian) and `academics:write` (school_admin).

## Business rules

- Activating a year deactivates the previous one in the same transaction.
- The active year can't be deleted (409 `academic_year_active`).
- A class with sections can't be deleted (409 `class_has_sections`).
- A subject assigned to any class can't be deleted (409 `subject_in_use`).
- `PUT /classes/{id}/subjects` validates that every subject belongs to the school and has no duplicates, then replaces the list atomically; array order = display order.
- Duplicate names/codes → 409 `duplicate` with `details` naming the field.
- Malformed UUIDs in the path → 404 (they can never match a row).

## For other modules

```go
year, err := academicsSvc.GetActiveAcademicYear(ctx)   // ErrNoActiveYear if none
class, err := academicsSvc.GetClass(ctx, classID)       // includes sections
subjects, err := academicsSvc.ListClassSubjects(ctx, classID)
```

## Seed (`make seed`, Dhaka Model School only)

Academic year **2026 (active)**, Classes 6–10 each with sections A and B (capacity 45), and 9 subjects (Bangla 1st/2nd, English 1st/2nd, Math, Science, BGS, ICT, Higher Math). Higher Math is assigned to Classes 9–10 as optional. Chattogram Ideal School is left empty on purpose.
