-- name: CreateSubject :one
INSERT INTO subjects (
    id, school_id, code, name, name_bn,
    cq_full_marks, cq_pass_marks, mcq_full_marks, mcq_pass_marks, practical_full_marks, practical_pass_marks
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
RETURNING *;

-- name: GetSubject :one
SELECT * FROM subjects
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- search matches code or either name, case-insensitively; empty search returns all.
-- name: ListSubjects :many
SELECT * FROM subjects
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR code ILIKE '%' || sqlc.arg(search) || '%'
       OR name ILIKE '%' || sqlc.arg(search) || '%' OR name_bn ILIKE '%' || sqlc.arg(search) || '%')
ORDER BY code
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountSubjects :one
SELECT count(*) FROM subjects
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(search)::text = '' OR code ILIKE '%' || sqlc.arg(search) || '%'
       OR name ILIKE '%' || sqlc.arg(search) || '%' OR name_bn ILIKE '%' || sqlc.arg(search) || '%');

-- name: UpdateSubject :one
UPDATE subjects SET
    code = $3, name = $4, name_bn = $5,
    cq_full_marks = $6, cq_pass_marks = $7, mcq_full_marks = $8, mcq_pass_marks = $9,
    practical_full_marks = $10, practical_pass_marks = $11
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteSubject :exec
UPDATE subjects SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Returns how many of the given subject IDs belong to the school (and are not deleted).
-- name: CountSubjectsInSchool :one
SELECT count(*) FROM subjects
WHERE id = ANY(sqlc.arg(ids)::uuid[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL;
