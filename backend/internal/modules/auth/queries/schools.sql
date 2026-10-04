-- name: CreateSchool :one
INSERT INTO schools (id, name, code, address, phone, email)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: GetSchool :one
SELECT * FROM schools
WHERE id = $1 AND deleted_at IS NULL;

-- name: GetSchoolByCode :one
SELECT * FROM schools
WHERE code = $1 AND deleted_at IS NULL;
