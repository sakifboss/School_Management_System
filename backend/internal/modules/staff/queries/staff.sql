-- name: CreateStaff :one
INSERT INTO staff (
    id, school_id, user_id, employee_code, full_name, full_name_bn, staff_type, designation, gender,
    phone, email, date_of_birth, joining_date, nid, qualification, address
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
RETURNING *;

-- name: GetStaff :one
SELECT * FROM staff
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: GetStaffByUser :one
SELECT * FROM staff
WHERE user_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateStaff :one
UPDATE staff SET
    employee_code = $3, full_name = $4, full_name_bn = $5, staff_type = $6, designation = $7, gender = $8,
    phone = $9, email = $10, date_of_birth = $11, joining_date = $12, nid = $13, qualification = $14,
    address = $15, status = $16
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetStaffUser :one
UPDATE staff SET user_id = $3
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteStaff :exec
UPDATE staff SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListStaff :many
SELECT * FROM staff
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(staff_type)::text = '' OR staff_type = sqlc.arg(staff_type))
  AND (sqlc.arg(status)::text = '' OR status = sqlc.arg(status))
  AND (sqlc.arg(search)::text = '' OR full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR full_name_bn ILIKE '%' || sqlc.arg(search) || '%'
       OR employee_code ILIKE sqlc.arg(search) || '%' OR phone LIKE '%' || sqlc.arg(search) || '%')
ORDER BY full_name
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountStaff :one
SELECT count(*) FROM staff
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(staff_type)::text = '' OR staff_type = sqlc.arg(staff_type))
  AND (sqlc.arg(status)::text = '' OR status = sqlc.arg(status))
  AND (sqlc.arg(search)::text = '' OR full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR full_name_bn ILIKE '%' || sqlc.arg(search) || '%'
       OR employee_code ILIKE sqlc.arg(search) || '%' OR phone LIKE '%' || sqlc.arg(search) || '%');

-- name: GetStaffByIDs :many
SELECT * FROM staff
WHERE id = ANY(sqlc.arg(ids)::uuid[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL;

-- name: UpdateStaffContact :one
-- Self-service (My Profile): only the fields a staff member may change.
UPDATE staff SET phone = $3, address = $4, qualification = $5
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetStaffPhoto :one
UPDATE staff SET photo_key = sqlc.narg(photo_key)
WHERE id = sqlc.arg(id) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL
RETURNING *;
