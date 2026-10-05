-- name: CreateAcademicYear :one
INSERT INTO academic_years (id, school_id, name, start_date, end_date)
VALUES ($1, $2, $3, $4, $5)
RETURNING *;

-- name: GetAcademicYear :one
SELECT * FROM academic_years
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListAcademicYears :many
SELECT * FROM academic_years
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY start_date DESC
LIMIT $2 OFFSET $3;

-- name: CountAcademicYears :one
SELECT count(*) FROM academic_years
WHERE school_id = $1 AND deleted_at IS NULL;

-- name: UpdateAcademicYear :one
UPDATE academic_years SET name = $3, start_date = $4, end_date = $5
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: DeactivateAcademicYears :exec
UPDATE academic_years SET is_active = false
WHERE school_id = $1 AND is_active AND deleted_at IS NULL;

-- name: ActivateAcademicYear :one
UPDATE academic_years SET is_active = true
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteAcademicYear :exec
UPDATE academic_years SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: GetActiveAcademicYear :one
SELECT * FROM academic_years
WHERE school_id = $1 AND is_active AND deleted_at IS NULL;
