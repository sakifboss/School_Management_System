-- name: CreateExam :one
INSERT INTO exams (id, school_id, academic_year_id, class_id, name, start_date, end_date)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetExam :one
SELECT * FROM exams
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Lock the exam row while publishing/unlocking or saving marks so status
-- changes and marks writes can't interleave.
-- name: GetExamForUpdate :one
SELECT * FROM exams
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
FOR UPDATE;

-- name: ListExams :many
SELECT * FROM exams
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id) AND deleted_at IS NULL
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
ORDER BY start_date NULLS LAST, created_at;

-- name: UpdateExam :one
UPDATE exams SET name = $3, start_date = $4, end_date = $5
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SetExamPublished :one
UPDATE exams SET status = 'published', published_at = now(), published_by = $3
WHERE id = $1 AND school_id = $2
RETURNING *;

-- name: SetExamDraft :one
UPDATE exams SET status = 'draft', published_at = NULL, published_by = NULL
WHERE id = $1 AND school_id = $2
RETURNING *;

-- name: SoftDeleteExam :exec
UPDATE exams SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CreateExamSubject :one
INSERT INTO exam_subjects (
    id, school_id, exam_id, subject_id, exam_date, is_optional, display_order,
    cq_full_marks, cq_pass_marks, mcq_full_marks, mcq_pass_marks, practical_full_marks, practical_pass_marks
) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
RETURNING *;

-- name: ListExamSubjects :many
SELECT * FROM exam_subjects
WHERE exam_id = $1 AND school_id = $2
ORDER BY display_order;

-- name: GetExamSubject :one
SELECT * FROM exam_subjects
WHERE id = $1 AND exam_id = $2 AND school_id = $3;

-- name: UpdateExamSubject :one
UPDATE exam_subjects SET
    exam_date = $4, cq_full_marks = $5, cq_pass_marks = $6, mcq_full_marks = $7, mcq_pass_marks = $8,
    practical_full_marks = $9, practical_pass_marks = $10
WHERE id = $1 AND exam_id = $2 AND school_id = $3
RETURNING *;

-- name: CountExamMarks :one
SELECT count(*) FROM marks
WHERE exam_id = $1 AND school_id = $2;

-- name: CountExamSubjectMarks :one
SELECT count(*) FROM marks
WHERE exam_subject_id = $1 AND school_id = $2;
