-- The activity log reads audit_logs (written by platform/audit from every
-- module). entity '' = every kind of change.

-- name: ListActivity :many
SELECT id, actor_id, action, entity, entity_id, before, after, created_at
FROM audit_logs
WHERE school_id = sqlc.arg(school_id)
  AND (sqlc.arg(entity)::text = '' OR entity = sqlc.arg(entity))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(lim) OFFSET sqlc.arg(off);

-- name: CountActivity :one
SELECT count(*) FROM audit_logs
WHERE school_id = sqlc.arg(school_id)
  AND (sqlc.arg(entity)::text = '' OR entity = sqlc.arg(entity));
