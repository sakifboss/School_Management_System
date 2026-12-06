-- name: CreateStudent :one
INSERT INTO students (
    id, school_id, student_code, full_name, full_name_bn, date_of_birth, gender, blood_group,
    religion, birth_registration_no, phone, email, present_address, permanent_address, admission_date
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
RETURNING *;

-- name: GetStudent :one
SELECT * FROM students
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateStudent :one
UPDATE students SET
    full_name = $3, full_name_bn = $4, date_of_birth = $5, gender = $6, blood_group = $7,
    religion = $8, birth_registration_no = $9, phone = $10, email = $11,
    present_address = $12, permanent_address = $13, admission_date = $14, status = $15
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteStudent :exec
UPDATE students SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Atomically bumps the per-school, per-year counter (creating it on first use).
-- name: NextStudentCode :one
INSERT INTO student_code_counters (school_id, year, last_value)
VALUES ($1, $2, 1)
ON CONFLICT (school_id, year) DO UPDATE SET last_value = student_code_counters.last_value + 1
RETURNING last_value;

-- Students enrolled in a given year, with optional filters. Ordered by roll
-- when a section is chosen (class register order), otherwise by admission no.
-- name: ListStudents :many
SELECT s.*, e.id AS enrollment_id, e.class_id, e.section_id, e.roll, e.status AS enrollment_status
FROM students s
JOIN enrollments e ON e.student_id = s.id AND e.school_id = s.school_id AND e.deleted_at IS NULL
WHERE s.school_id = sqlc.arg(school_id) AND s.deleted_at IS NULL
  AND e.academic_year_id = sqlc.arg(academic_year_id)
  AND (sqlc.narg(class_id)::uuid IS NULL OR e.class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR e.section_id = sqlc.narg(section_id))
  AND (sqlc.narg(section_ids)::uuid[] IS NULL OR e.section_id = ANY(sqlc.narg(section_ids)::uuid[]))
  AND (sqlc.arg(status)::text = '' OR s.status = sqlc.arg(status))
  AND (sqlc.arg(search)::text = '' OR s.full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR s.full_name_bn ILIKE '%' || sqlc.arg(search) || '%' OR s.student_code ILIKE sqlc.arg(search) || '%')
ORDER BY CASE WHEN sqlc.narg(section_id)::uuid IS NOT NULL THEN e.roll END, s.student_code
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountStudents :one
SELECT count(*)
FROM students s
JOIN enrollments e ON e.student_id = s.id AND e.school_id = s.school_id AND e.deleted_at IS NULL
WHERE s.school_id = sqlc.arg(school_id) AND s.deleted_at IS NULL
  AND e.academic_year_id = sqlc.arg(academic_year_id)
  AND (sqlc.narg(class_id)::uuid IS NULL OR e.class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR e.section_id = sqlc.narg(section_id))
  AND (sqlc.narg(section_ids)::uuid[] IS NULL OR e.section_id = ANY(sqlc.narg(section_ids)::uuid[]))
  AND (sqlc.arg(status)::text = '' OR s.status = sqlc.arg(status))
  AND (sqlc.arg(search)::text = '' OR s.full_name ILIKE '%' || sqlc.arg(search) || '%'
       OR s.full_name_bn ILIKE '%' || sqlc.arg(search) || '%' OR s.student_code ILIKE sqlc.arg(search) || '%');

-- Which of these admission numbers are already used (CSV import pre-check).
-- name: ListExistingStudentCodes :many
SELECT student_code FROM students
WHERE student_code = ANY(sqlc.arg(codes)::text[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL;

-- Student panel S1 ---------------------------------------------------------

-- name: GetStudentByUser :one
SELECT * FROM students
WHERE user_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: SetStudentUser :one
UPDATE students SET user_id = $3
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetStudentPhoto :one
UPDATE students SET photo_key = sqlc.narg(photo_key)
WHERE id = sqlc.arg(id) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL
RETURNING *;
