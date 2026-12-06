# Events module (Admin A1)

The school calendar: holidays, exams, meetings, sports, cultural and academic events. Code:
`backend/internal/modules/events/`.

## Table

`events` (migration `000013_events`): `title`, `description`, `category` (holiday, exam, meeting, sports,
cultural, academic, other), `start_date`..`end_date` (inclusive), optional `start_minute` / `end_minute` (minutes
after midnight, Dhaka time; both NULL = all day), `location`, `audience_roles` (empty = everyone), `created_by`,
soft delete.

Checks in the database: end date on or after the start date; both times or neither; on a one-day event the end time
after the start time (an overnight event, e.g. a camp from 18:00 to 09:00 the next day, is fine).

## Endpoints (all under `/api/v1`)

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/events?from=&to=[&category=]` | events:read | events overlapping the range (at most 366 days), earliest first; not paged (at most 500) |
| GET | `/events/upcoming[?limit=5]` | events:read | events ending today (Dhaka) or later; limit 1–50 |
| GET | `/events/{id}` | events:read | 404 `event_not_found` if meant for other roles |
| POST | `/events` | events:write | `start_time` / `end_time` as "HH:MM"; `end_date` defaults to `start_date` |
| PUT | `/events/{id}` | events:write | replaces the event |
| DELETE | `/events/{id}` | events:write | soft delete |

Permissions: `events:read` for every role (admin, teacher, accountant, librarian, student, guardian);
`events:write` for admins.

## Rules

- Visibility: managers (`events:write`) see every event; everyone else sees events with no audience or with one of
  their roles (the same rule as notices, without class targeting).
- "Today" for `upcoming` is the Asia/Dhaka date, so an event is still upcoming until its last day ends in Dhaka.
- Create, update and delete write an audit row (`event.create`, `event.update`, `event.delete`) with the title,
  category and dates: they show in the admin's Recent activities.
- Validation errors are 422 with a field each (`title`, `start_date`, `end_date`, `start_time`, `end_time`,
  `category`, `audience_roles`).

## Seed

The demo school gets this year's national holidays (21 February, 26 March, 14 April, 1 May, 16 December) and five
school events in the coming weeks (staff meeting, parents meeting, science fair, sports day, fee collection week),
some limited to roles. The seed skips the calendar if the year already has events.

## Manual test (Bruno: `api/bruno/events`)

1. Log in as `admin@dms.edu.bd`, run **list-events** (this month) and **upcoming-events**.
2. **create-event** (saves `eventId`), **get-event**, **update-event** (moves it and limits it to guardians),
   **delete-event**.
3. **create-event-invalid** → 422 `end_time` (end before start).
4. Log in as `teacher@dms.edu.bd` and run **list-events**: the fee collection week (accountants and guardians) is
   not there; **create-event** → 403.
