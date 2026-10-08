# Notices module (Phase 8)

The school notice board: notices targeted by role, class and section, with scheduled publishing, expiry, pinning
and file attachments.
Code: `backend/internal/modules/notices/`.

## Tables

| Table | Notes |
|---|---|
| `notices` | `title`, `body`, `audience_roles text[]` (empty = every role), `class_id` / `section_id` (NULL = not limited), `publish_at`, `expires_at` (NULL = never), `is_pinned`, `created_by`. Checks: a section needs its class; `expires_at > publish_at`. Soft delete. |
| `notice_attachments` | PDF / JPEG / PNG files (max 5 MB, max 5 per notice) stored under `schools/<school>/notices/<notice>/<id>.<ext>`. |

## Who sees what

A notice is on a user's **board** when **all** of these hold:

1. it is published (`publish_at <= now`) and not expired;
2. `audience_roles` is empty **or** contains one of the user's roles;
3. it has no class, **or** the user has `sections:all`, **or** (section notice) the user works with that section,
   **or** (class notice) the user works with any section of that class. "Works with" = the staff section scope
   (teaches a subject there or is class teacher).

The rule lives in one SQL query (`ListVisibleNotices`) and its Go mirror `canSee` for single notices. A notice that
is not on the caller's board is **404** (not 403), so its existence isn't revealed.

Managers (`notices:write`) see every notice, including scheduled and expired ones, filterable by `?state=`;
`?view=board` shows their own board instead (the dashboards use it).

State is derived (pure function `stateAt`, table-driven tests): `scheduled` → `active` → `expired`.

## Endpoints (all under `/api/v1`)

| Method | Path | Permission |
|---|---|---|
| GET | `/notices?state=&view=board` | notices:read |
| POST | `/notices` | notices:write |
| GET | `/notices/{id}` | notices:read (board rules) |
| PUT / DELETE | `/notices/{id}` | notices:write |
| POST | `/notices/{id}/attachments` (multipart `file`) | notices:write |
| GET | `/notices/{id}/attachments/{attachmentId}` | notices:read (board rules) |
| DELETE | `/notices/{id}/attachments/{attachmentId}` | notices:write |

Permissions: `notices:read` (admin, teacher, accountant, librarian), `notices:write` (admin). Students and guardians
get `notices:read` with their portal (Phase 10); the targeting already supports their roles.

## Rules

- `section_id` alone is enough — the class is filled in from the section; a class and a section of another class is 422.
- `publish_at` defaults to now on create and is kept on update when omitted. Targeting is replaced on update.
- Upload type is detected from the file bytes (`http.DetectContentType`), never from the client's header.
- Deleting a notice soft-deletes it and its attachments in one transaction, then removes the files.

## Seed (Dhaka Model School)

Five notices: Annual Sports Day (everyone, pinned), marks-entry deadline (teachers, expires in 2 weeks), SSC
registration (Class 9), monthly fee last date (guardians + accountant), winter vacation (scheduled for next week).
