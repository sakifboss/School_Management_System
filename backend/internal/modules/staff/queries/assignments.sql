-- name: CreateAssignment :one
INSERT INTO teacher_subject_assignments (id, school_id, staff_id, academic_year_id, class_id, section_id, subject_id)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetAssignment :one
SELECT * FROM teacher_subject_assignments
WHERE id = $1 AND school_id = $2;

-- name: DeleteAssignment :execrows
DELETE FROM teacher_subject_assignments
WHERE id = $1 AND school_id = $2;

-- name: DeleteSectionAssignments :exec
DELETE FROM teacher_subject_assignments
WHERE academic_year_id = $1 AND section_id = $2 AND school_id = $3;

-- name: ListAssignments :many
SELECT * FROM teacher_subject_assignments
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id)
  AND (sqlc.narg(staff_id)::uuid IS NULL OR staff_id = sqlc.narg(staff_id))
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
  AND (sqlc.narg(section_id)::uuid IS NULL OR section_id = sqlc.narg(section_id))
ORDER BY class_id, section_id, subject_id;

-- name: CountStaffAssignments :one
SELECT ((SELECT count(*) FROM teacher_subject_assignments t
         WHERE t.staff_id = sqlc.arg(staff_id)::uuid AND t.school_id = sqlc.arg(school_id)::uuid)
      + (SELECT count(*) FROM class_teachers c
         WHERE c.staff_id = sqlc.arg(staff_id)::uuid AND c.school_id = sqlc.arg(school_id)::uuid))::bigint AS total;

-- name: CountSectionAssignments :one
SELECT ((SELECT count(*) FROM teacher_subject_assignments t
         WHERE t.section_id = sqlc.arg(section_id)::uuid AND t.school_id = sqlc.arg(school_id)::uuid)
      + (SELECT count(*) FROM class_teachers c
         WHERE c.section_id = sqlc.arg(section_id)::uuid AND c.school_id = sqlc.arg(school_id)::uuid))::bigint AS total;

-- name: UpsertClassTeacher :one
INSERT INTO class_teachers (id, school_id, staff_id, academic_year_id, class_id, section_id)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (academic_year_id, section_id) DO UPDATE SET staff_id = EXCLUDED.staff_id
RETURNING *;

-- name: DeleteClassTeacher :execrows
DELETE FROM class_teachers
WHERE academic_year_id = $1 AND section_id = $2 AND school_id = $3;

-- name: ListClassTeachers :many
SELECT * FROM class_teachers
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id)
  AND (sqlc.narg(staff_id)::uuid IS NULL OR staff_id = sqlc.narg(staff_id))
ORDER BY class_id, section_id;

-- Sections a teacher may work with in a year: any section where they teach
-- a subject or are the class teacher.
-- name: ListStaffSectionIDs :many
SELECT t.section_id FROM teacher_subject_assignments t
WHERE t.staff_id = sqlc.arg(staff_id)::uuid AND t.academic_year_id = sqlc.arg(academic_year_id)::uuid AND t.school_id = sqlc.arg(school_id)::uuid
UNION
SELECT c.section_id FROM class_teachers c
WHERE c.staff_id = sqlc.arg(staff_id)::uuid AND c.academic_year_id = sqlc.arg(academic_year_id)::uuid AND c.school_id = sqlc.arg(school_id)::uuid;
