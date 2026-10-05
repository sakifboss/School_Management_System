-- name: CreateEnrollment :one
INSERT INTO enrollments (id, school_id, student_id, academic_year_id, class_id, section_id, roll, promoted_from_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetEnrollment :one
SELECT * FROM enrollments
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: GetEnrollmentsByIDs :many
SELECT * FROM enrollments
WHERE id = ANY(sqlc.arg(ids)::uuid[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL;

-- name: ListStudentEnrollments :many
SELECT * FROM enrollments
WHERE student_id = $1 AND school_id = $2 AND deleted_at IS NULL
ORDER BY created_at DESC;

-- name: UpdateEnrollmentPlacement :one
UPDATE enrollments SET section_id = $3, roll = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetEnrollmentStatus :exec
UPDATE enrollments SET status = $3
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Rolls already taken in a section for a year (used to plan promotions and imports).
-- name: ListTakenRolls :many
SELECT roll FROM enrollments
WHERE academic_year_id = $1 AND section_id = $2 AND school_id = $3 AND deleted_at IS NULL;

-- Which of these students already have an enrollment in the year.
-- name: ListStudentsEnrolledInYear :many
SELECT student_id FROM enrollments
WHERE student_id = ANY(sqlc.arg(student_ids)::uuid[]) AND academic_year_id = sqlc.arg(academic_year_id)
  AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL;

-- name: SoftDeleteStudentEnrollments :exec
UPDATE enrollments SET deleted_at = now()
WHERE student_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Usage checks for the academics module (before deleting a section/year).
-- name: CountEnrollmentsInSection :one
SELECT count(*) FROM enrollments
WHERE section_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CountEnrollmentsInYear :one
SELECT count(*) FROM enrollments
WHERE academic_year_id = $1 AND school_id = $2 AND deleted_at IS NULL;
