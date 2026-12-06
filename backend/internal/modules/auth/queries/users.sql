-- name: CreateUser :one
INSERT INTO users (id, school_id, email, password_hash, full_name, phone, locale)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- Login is the only lookup not scoped by school: the email identifies the
-- tenant. Every other user query filters by school_id.
-- name: GetUserByEmailForLogin :one
SELECT * FROM users
WHERE email = $1 AND deleted_at IS NULL;

-- school_id may be NULL for platform users, so compare with IS NOT DISTINCT FROM.
-- name: GetUserInSchool :one
SELECT * FROM users
WHERE id = sqlc.arg(id)
  AND school_id IS NOT DISTINCT FROM sqlc.narg(school_id)::uuid
  AND deleted_at IS NULL;

-- name: UpdateUserPassword :exec
UPDATE users SET password_hash = sqlc.arg(password_hash)
WHERE id = sqlc.arg(id)
  AND school_id IS NOT DISTINCT FROM sqlc.narg(school_id)::uuid
  AND deleted_at IS NULL;

-- name: TouchUserLastLogin :exec
UPDATE users SET last_login_at = now()
WHERE id = $1;

-- ListUserNames returns id and name of the given users of one school
-- (deleted ones included: an old audit row still shows who did it).
-- name: ListUserNames :many
SELECT id, full_name FROM users
WHERE id = ANY(sqlc.arg(ids)::uuid[]) AND school_id = sqlc.arg(school_id);
