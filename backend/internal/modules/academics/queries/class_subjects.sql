-- name: ListClassSubjects :many
SELECT cs.id, cs.class_id, cs.subject_id, cs.is_optional, cs.display_order,
       s.code, s.name, s.name_bn,
       s.cq_full_marks, s.cq_pass_marks, s.mcq_full_marks, s.mcq_pass_marks,
       s.practical_full_marks, s.practical_pass_marks
FROM class_subjects cs
JOIN subjects s ON s.id = cs.subject_id AND s.school_id = cs.school_id AND s.deleted_at IS NULL
WHERE cs.class_id = $1 AND cs.school_id = $2
ORDER BY cs.display_order, s.code;

-- name: DeleteClassSubjects :exec
DELETE FROM class_subjects
WHERE class_id = $1 AND school_id = $2;

-- name: InsertClassSubject :exec
INSERT INTO class_subjects (id, school_id, class_id, subject_id, is_optional, display_order)
VALUES ($1, $2, $3, $4, $5, $6);

-- name: CountClassesUsingSubject :one
SELECT count(*) FROM class_subjects cs
JOIN classes c ON c.id = cs.class_id AND c.deleted_at IS NULL
WHERE cs.subject_id = $1 AND cs.school_id = $2;
