# Emergency contacts

Emergency numbers shown on every panel (admin, teachers, staff, students, parents): the country-wide numbers, built
into the API, and each school's own numbers, which the office manages. Code: `backend/internal/modules/emergency/`.

## Data

Table `emergency_contacts` (migration 17): `name`, `name_bn`, `phone`, `category`, `notes`, `sort_order`, soft
delete. Every row belongs to a school (`school_id` from the login, never from the request).

Categories: `emergency`, `school`, `police`, `fire`, `hospital`, `ambulance`, `helpline`, `other` (the apps pick an
icon from it).

The **national** list is a constant in `model.go`, the same for every school:

| Number | Service |
|---|---|
| 999 | National Emergency Service (police, fire service, ambulance), free, 24 hours |
| 1098 | Child Helpline |
| 109 | Helpline for violence against women and children |

Only well-established, toll-free numbers are built in. Local numbers (the nearest thana, hospital, fire station,
the principal) are for each school to add, so someone who knows the area checks them; a wrong emergency number is
worse than none. The seed adds only the demo school's office number.

## Permissions

- `emergency:read`: every system role (super_admin, school_admin, teacher, accountant, librarian, student,
  guardian).
- `emergency:write`: super_admin, school_admin.

## Endpoints (under `/api/v1`)

| Method | Path | Permission | What |
|---|---|---|---|
| GET | `/emergency-contacts` | `emergency:read` | `{national: [...], school: [...]}`, school contacts in the office's order |
| POST | `/emergency-contacts` | `emergency:write` | add (goes last); 409 `too_many_contacts` past 50 |
| PUT | `/emergency-contacts/{id}` | `emergency:write` | change (keeps its place) |
| DELETE | `/emergency-contacts/{id}` | `emergency:write` | remove (204) |
| PUT | `/emergency-contacts/order` | `emergency:write` | `{ids: [...]}`: every contact of the school exactly once, in the new order |

Validation (422 `validation_failed`): `name` required, at most 100 characters (`name_bn` too); `phone` 3 to 15
digits with spaces or dashes inside and an optional leading `+` (so `999`, `02-9555555`, `+880 1711-000000`); a
known `category` (default `other`); `notes` at most 300 characters. Another school's contact id gets 404
`contact_not_found`.

Adds and reorders take a per-school advisory lock, so two admins adding at once can't pass the limit. Every change is
audited (`emergency_contact.create`, `.update`, `.delete`, `.reorder`) and shows in the activity log.

## Manual test (Bruno, `api/bruno/emergency/`)

1. Log in as `admin@dms.edu.bd`, run **list-emergency-contacts**: 999, 1098, 109 and the school office.
2. **create-emergency-contact** (saves `contactId`), **update-emergency-contact**, then **reorder-emergency-contacts**
   with both ids, and **list** again to see the order.
3. **create-emergency-contact-invalid**: 422 with field errors.
4. Log in as `parent@dms.edu.bd` (or `teacher@dms.edu.bd`): the list works, adding gets 403.
5. **delete-emergency-contact**: 204, again 404.
