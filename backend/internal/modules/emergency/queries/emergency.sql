-- name: ListContacts :many
SELECT * FROM emergency_contacts
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY sort_order, created_at, id;

-- name: CountContacts :one
SELECT count(*) FROM emergency_contacts
WHERE school_id = $1 AND deleted_at IS NULL;

-- NextSortOrder puts a new contact after the existing ones.
-- name: NextSortOrder :one
SELECT COALESCE(MAX(sort_order), -1)::integer + 1 FROM emergency_contacts
WHERE school_id = $1 AND deleted_at IS NULL;

-- name: CreateContact :one
INSERT INTO emergency_contacts (id, school_id, name, name_bn, phone, category, notes, sort_order)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetContact :one
SELECT * FROM emergency_contacts
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateContact :one
UPDATE emergency_contacts SET name = $3, name_bn = $4, phone = $5, category = $6, notes = $7
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetSortOrder :exec
UPDATE emergency_contacts SET sort_order = $3
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: SoftDeleteContact :exec
UPDATE emergency_contacts SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;
