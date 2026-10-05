-- name: CreateSection :one
INSERT INTO sections (id, school_id, class_id, name, capacity)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: GetSection :one
SELECT * FROM sections
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListSectionsByClass :many
SELECT * FROM sections
WHERE class_id = $1 AND school_id = $2 AND deleted_at IS NULL
ORDER BY name;

-- name: ListSectionsByClasses :many
SELECT * FROM sections
WHERE class_id = ANY(sqlc.arg(class_ids)::uuid[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL
ORDER BY name;

-- name: CountSectionsByClass :one
SELECT count(*) FROM sections
WHERE class_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateSection :one
UPDATE sections SET name = $3, capacity = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteSection :exec
UPDATE sections SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;
