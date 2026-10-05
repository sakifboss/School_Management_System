-- name: CreateClass :one
INSERT INTO classes (id, school_id, name, numeric_level)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetClass :one
SELECT * FROM classes
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListClasses :many
SELECT * FROM classes
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY numeric_level
LIMIT $2 OFFSET $3;

-- name: CountClasses :one
SELECT count(*) FROM classes
WHERE school_id = $1 AND deleted_at IS NULL;

-- name: UpdateClass :one
UPDATE classes SET name = $3, numeric_level = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteClass :exec
UPDATE classes SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;
