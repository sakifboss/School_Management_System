-- name: CreateNotice :one
INSERT INTO notices (id, school_id, title, body, audience_roles, class_id, section_id, publish_at, expires_at, is_pinned, created_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
RETURNING *;

-- name: GetNotice :one
SELECT * FROM notices
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: UpdateNotice :one
UPDATE notices SET title = $3, body = $4, audience_roles = $5, class_id = $6, section_id = $7,
    publish_at = $8, expires_at = $9, is_pinned = $10
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteNotice :exec
UPDATE notices SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- ListAllNotices is the managers' list: every notice, optionally by state
-- (scheduled = not yet published, active = visible now, expired).
-- name: ListAllNotices :many
SELECT * FROM notices
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(state)::text = ''
       OR (sqlc.arg(state) = 'scheduled' AND publish_at > sqlc.arg(now)::timestamptz)
       OR (sqlc.arg(state) = 'active' AND publish_at <= sqlc.arg(now) AND (expires_at IS NULL OR expires_at > sqlc.arg(now)))
       OR (sqlc.arg(state) = 'expired' AND expires_at <= sqlc.arg(now)))
ORDER BY is_pinned DESC, publish_at DESC, id DESC
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountAllNotices :one
SELECT count(*) FROM notices
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND (sqlc.arg(state)::text = ''
       OR (sqlc.arg(state) = 'scheduled' AND publish_at > sqlc.arg(now)::timestamptz)
       OR (sqlc.arg(state) = 'active' AND publish_at <= sqlc.arg(now) AND (expires_at IS NULL OR expires_at > sqlc.arg(now)))
       OR (sqlc.arg(state) = 'expired' AND expires_at <= sqlc.arg(now)));

-- ListVisibleNotices is the notice board of one viewer: published, not
-- expired, and targeted at one of the viewer's roles and sections.
-- all_sections = the viewer may see every class/section (sections:all);
-- otherwise class_ids are the classes of section_ids.
-- name: ListVisibleNotices :many
SELECT * FROM notices
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND publish_at <= sqlc.arg(now)::timestamptz AND (expires_at IS NULL OR expires_at > sqlc.arg(now))
  AND (cardinality(audience_roles) = 0 OR audience_roles && sqlc.arg(roles)::text[])
  AND (class_id IS NULL OR sqlc.arg(all_sections)::boolean
       OR (section_id IS NULL AND class_id = ANY(sqlc.arg(class_ids)::uuid[]))
       OR section_id = ANY(sqlc.arg(section_ids)::uuid[]))
ORDER BY is_pinned DESC, publish_at DESC, id DESC
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountVisibleNotices :one
SELECT count(*) FROM notices
WHERE school_id = sqlc.arg(school_id) AND deleted_at IS NULL
  AND publish_at <= sqlc.arg(now)::timestamptz AND (expires_at IS NULL OR expires_at > sqlc.arg(now))
  AND (cardinality(audience_roles) = 0 OR audience_roles && sqlc.arg(roles)::text[])
  AND (class_id IS NULL OR sqlc.arg(all_sections)::boolean
       OR (section_id IS NULL AND class_id = ANY(sqlc.arg(class_ids)::uuid[]))
       OR section_id = ANY(sqlc.arg(section_ids)::uuid[]));

-- name: CreateAttachment :one
INSERT INTO notice_attachments (id, school_id, notice_id, file_name, content_type, size_bytes, storage_key, uploaded_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- name: GetAttachment :one
SELECT * FROM notice_attachments
WHERE id = $1 AND notice_id = $2 AND school_id = $3 AND deleted_at IS NULL;

-- name: ListAttachments :many
SELECT * FROM notice_attachments
WHERE notice_id = ANY(sqlc.arg(notice_ids)::uuid[]) AND school_id = sqlc.arg(school_id) AND deleted_at IS NULL
ORDER BY created_at, id;

-- name: CountAttachments :one
SELECT count(*) FROM notice_attachments
WHERE notice_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: SoftDeleteAttachment :exec
UPDATE notice_attachments SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: SoftDeleteNoticeAttachments :exec
UPDATE notice_attachments SET deleted_at = now()
WHERE notice_id = $1 AND school_id = $2 AND deleted_at IS NULL;
