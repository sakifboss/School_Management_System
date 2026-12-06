-- name: CreateGuardian :one
INSERT INTO guardians (id, school_id, full_name, full_name_bn, phone, email, occupation, nid, address)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: GetGuardian :one
SELECT * FROM guardians
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: GetGuardianByPhone :one
SELECT * FROM guardians
WHERE phone = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateGuardian :one
UPDATE guardians SET full_name = $3, full_name_bn = $4, phone = $5, email = $6, occupation = $7, nid = $8, address = $9
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: ListGuardians :many
SELECT * FROM guardians
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR full_name_bn ILIKE '%' || sqlc.arg(search) || '%' OR phone LIKE '%' || sqlc.arg(search) || '%')
ORDER BY full_name
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountGuardians :one
SELECT count(*) FROM guardians
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR full_name_bn ILIKE '%' || sqlc.arg(search) || '%' OR phone LIKE '%' || sqlc.arg(search) || '%');

-- name: LinkGuardian :exec
INSERT INTO student_guardians (student_id, guardian_id, school_id, relation, is_primary)
VALUES ($1, $2, $3, $4, $5);

-- name: UnlinkGuardian :execrows
DELETE FROM student_guardians
WHERE student_id = $1 AND guardian_id = $2 AND school_id = $3;

-- name: ClearPrimaryGuardian :exec
UPDATE student_guardians SET is_primary = false
WHERE student_id = $1 AND school_id = $2 AND is_primary;

-- name: SetPrimaryGuardian :execrows
UPDATE student_guardians SET is_primary = true
WHERE student_id = $1 AND guardian_id = $2 AND school_id = $3;

-- name: CountStudentGuardians :one
SELECT count(*) FROM student_guardians
WHERE student_id = $1 AND school_id = $2;

-- name: ListStudentGuardians :many
SELECT g.*, sg.relation, sg.is_primary
FROM student_guardians sg
JOIN guardians g ON g.id = sg.guardian_id AND g.deleted_at IS NULL
WHERE sg.student_id = $1 AND sg.school_id = $2
ORDER BY sg.is_primary DESC, g.full_name;

-- name: ListGuardianStudents :many
SELECT s.id, s.student_code, s.full_name, s.full_name_bn, sg.relation, sg.is_primary
FROM student_guardians sg
JOIN students s ON s.id = sg.student_id AND s.deleted_at IS NULL
WHERE sg.guardian_id = $1 AND sg.school_id = $2
ORDER BY s.full_name;

-- name: GetGuardianByUser :one
SELECT * FROM guardians
WHERE user_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: SetGuardianUser :one
UPDATE guardians SET user_id = $3
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: IsGuardianOf :one
SELECT EXISTS (
    SELECT 1 FROM student_guardians sg
    JOIN students s ON s.id = sg.student_id AND s.deleted_at IS NULL
    WHERE sg.guardian_id = $1 AND sg.student_id = $2 AND sg.school_id = $3
);
