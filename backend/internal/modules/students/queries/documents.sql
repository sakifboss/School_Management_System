-- name: CreateDocument :one
INSERT INTO student_documents (id, school_id, student_id, kind, file_name, content_type, size_bytes, storage_key, uploaded_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: GetDocument :one
SELECT * FROM student_documents
WHERE id = $1 AND student_id = $2 AND school_id = $3 AND deleted_at IS NULL;

-- name: ListDocuments :many
SELECT * FROM student_documents
WHERE student_id = $1 AND school_id = $2 AND deleted_at IS NULL
ORDER BY created_at DESC;

-- name: SoftDeleteDocument :exec
UPDATE student_documents SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;
