-- name: ListSectionSubjectMarks :many
SELECT * FROM marks
WHERE school_id = $1 AND exam_subject_id = $2 AND section_id = $3;

-- name: ListSectionSubjectMarksForUpdate :many
SELECT * FROM marks
WHERE school_id = $1 AND exam_subject_id = $2 AND section_id = $3
FOR UPDATE;

-- name: UpsertMarks :one
INSERT INTO marks (id, school_id, exam_id, exam_subject_id, enrollment_id, section_id, cq, mcq, practical, is_absent, entered_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
ON CONFLICT (exam_subject_id, enrollment_id) DO UPDATE
SET cq = EXCLUDED.cq, mcq = EXCLUDED.mcq, practical = EXCLUDED.practical,
    is_absent = EXCLUDED.is_absent, entered_by = EXCLUDED.entered_by, section_id = EXCLUDED.section_id
RETURNING *;

-- name: ListExamMarks :many
SELECT * FROM marks
WHERE school_id = $1 AND exam_id = $2;

-- name: DeleteExamResults :exec
DELETE FROM results
WHERE exam_id = $1 AND school_id = $2;

-- name: InsertResult :exec
INSERT INTO results (
    id, school_id, exam_id, enrollment_id, section_id, total_marks, full_marks, gpa_x100,
    letter_grade, is_pass, failed_subjects, merit_position, subjects
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13);

-- name: ListSectionResults :many
SELECT * FROM results
WHERE school_id = $1 AND exam_id = $2 AND section_id = $3
ORDER BY merit_position NULLS LAST;

-- name: GetResult :one
SELECT * FROM results
WHERE school_id = $1 AND exam_id = $2 AND enrollment_id = $3;

-- name: ListEnrollmentResults :many
SELECT r.*, e.name AS exam_name, e.published_at
FROM results r
JOIN exams e ON e.id = r.exam_id AND e.deleted_at IS NULL AND e.status = 'published'
WHERE r.school_id = $1 AND r.enrollment_id = $2
ORDER BY e.published_at;
