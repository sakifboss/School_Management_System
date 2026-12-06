# Staff module (Phase 4)

Owns **staff, login accounts for staff, teacher-subject assignments and class
teachers**, and decides **which sections a user may work with**.
Code: `backend/internal/modules/staff/`.

## Tables

| Table | Notes |
|---|---|
| `staff` | `employee_code` unique per school; `staff_type` teacher / admin / accountant / librarian / support; `status` active / on_leave / resigned / retired; optional `user_id` (unique) links a login; `photo_key` (Teacher T1, migration 14) is the photo's storage key, NULL = none. Soft delete. |
| `teacher_subject_assignments` | staff + year + class + section + subject. **One teacher per subject per section per year.** |
| `class_teachers` | One class teacher per section per year. |

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET / POST | `/staff` (`?staff_type=&status=&q=`) | staff:read / staff:write |
| GET | `/staff/me` | any logged-in staff member |
| PUT | `/staff/me` | any logged-in staff member: phone, address, qualification only (audit `staff.self_update`) |
| PUT / DELETE | `/staff/me/photo` | any logged-in staff member: own photo (multipart `file`) |
| GET | `/staff/{id}/photo` | staff:read for anyone's; others only their own (else 404) |
| PUT / DELETE | `/staff/{id}/photo` | staff:write |
| GET / PUT / DELETE | `/staff/{id}` | read / write / write |
| POST | `/staff/{id}/account` | write — creates a login; role from staff type |
| GET / POST | `/teacher-assignments` (`?staff_id=&class_id=&section_id=&academic_year_id=`) | read / write |
| DELETE | `/teacher-assignments/{id}` | write |
| PUT | `/teacher-assignments/sections/{sectionId}` | write — replace a section's subject→teacher matrix |
| GET | `/class-teachers` | read |
| PUT / DELETE | `/class-teachers/{sectionId}` | write |

All assignment/class-teacher endpoints default to the **active academic year** (`academic_year_id` to override).

Permissions: `staff:read` (school_admin, accountant), `staff:write` (school_admin), and
**`sections:all`** (school_admin, accountant, librarian) which lifts the section restriction below.

## Rules

- Only active staff of type **teacher** or **admin** can be assigned (head teachers often teach).
- The subject must be in the section's class (`class_subjects`).
- A staff member with assignments or class-teacher roles can't be deleted (409 `staff_has_assignments`).
- Academics refuses to delete a section that has assignments or a class teacher (`section_in_use`).
- `POST /staff/{id}/account` calls the auth module's `CreateUser`; staff type → role: teacher → teacher, admin → school_admin, accountant → accountant, librarian → librarian. Support staff get no login.

## My Profile and photos (Teacher panel T1)

- A staff member changes only **phone, address and qualification** about themselves; name, code, designation,
  type, status, dates and NID stay with the admin (`PUT /staff/{id}`).
- Photos: JPEG, PNG or WebP (type read from the bytes, never the client's header), at most 2 MB (422 otherwise,
  413 for a body over ~3 MB). Each upload gets a new key (`schools/<school>/staff/<id>/photo-<uuid>.<ext>`), so
  browsers never show an old cached photo, and the old file is removed. Every staff response has `has_photo`.
- Files go through `platform/storage.Storage`; the API uses the Postgres store (`stored_files`) by default.

## Section scope ("a teacher only sees their own sections")

`staff.SectionScope` is enforced **in services**, not just hidden in the UI:

| Caller | Allowed sections |
|---|---|
| No principal (seed, background job) | all |
| Has `sections:all` | all |
| Otherwise (teachers) | sections where they teach a subject **or** are class teacher, in the active year |
| Login without a staff record | none |

Today the students module uses it: a teacher's student list only contains their sections,
`?section_id=` of another section → 403 `section_not_assigned`, opening another section's
student/enrollment/document → 404, and the guardian directory → 403.
`CanTeachSubject(section, subject)` is ready for marks entry (Phase 6).

## Seed (Dhaka Model School)

| Code | Name | Type | Login |
|---|---|---|---|
| H-001 | Rahim Uddin | admin (Head Teacher) | admin@dms.edu.bd |
| T-001 | Karim Hossain | teacher | teacher@dms.edu.bd |
| T-002 | Shirin Sultana | teacher | — |
| T-003 | Abdur Rahman | teacher | — |
| A-001 | Nasrin Akter | accountant | accountant@dms.edu.bd |
| S-001 | Abul Kalam | support | — |

Karim teaches Math in 6-A and 6-B and is class teacher of 6-A, so `teacher@dms.edu.bd`
sees the 5 students of Class 6 but not the 2 in 9-A. Shirin: Bangla 6-A/6-B, class teacher 6-B.
Abdur: English, Math, Science in 9-A, class teacher 9-A.
