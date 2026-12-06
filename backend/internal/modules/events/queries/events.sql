-- name: CreateEvent :one
INSERT INTO events (id, school_id, title, description, category, start_date, end_date,
    start_minute, end_minute, location, audience_roles, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
RETURNING *;

-- name: GetEvent :one
SELECT * FROM events
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateEvent :one
UPDATE events SET title = $3, description = $4, category = $5, start_date = $6, end_date = $7,
    start_minute = $8, end_minute = $9, location = $10, audience_roles = $11
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteEvent :exec
UPDATE events SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- ListEvents returns the events overlapping the days from..to (inclusive),
-- earliest first. all_roles = the viewer manages events and sees every one;
-- otherwise only events for everyone or for one of the viewer's roles.
-- category '' = any category.
-- name: ListEvents :many
SELECT * FROM events
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND start_date <= sqlc.arg(to_date)::date AND end_date >= sqlc.arg(from_date)::date
  AND (sqlc.arg(category)::text = '' OR category = sqlc.arg(category))
  AND (sqlc.arg(all_roles)::boolean OR cardinality(audience_roles) = 0 OR audience_roles && sqlc.arg(roles)::text[])
ORDER BY start_date, start_minute NULLS FIRST, title, id
LIMIT sqlc.arg(lim);

-- UpcomingEvents is the next events from a day on (also ones still running).
-- name: UpcomingEvents :many
SELECT * FROM events
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND end_date >= sqlc.arg(from_date)::date
  AND (sqlc.arg(all_roles)::boolean OR cardinality(audience_roles) = 0 OR audience_roles && sqlc.arg(roles)::text[])
ORDER BY start_date, start_minute NULLS FIRST, title, id
LIMIT sqlc.arg(lim);
