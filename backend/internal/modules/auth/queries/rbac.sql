-- name: GetSystemRoleByName :one
SELECT * FROM roles
WHERE name = $1 AND school_id IS NULL AND deleted_at IS NULL;

-- name: AssignRole :exec
INSERT INTO user_roles (user_id, role_id, school_id)
VALUES ($1, $2, $3)
ON CONFLICT (user_id, role_id) DO NOTHING;

-- Roles visible to a user: system roles plus custom roles of their own school.
-- name: ListUserRoleNames :many
SELECT r.name
FROM user_roles ur
JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
WHERE ur.user_id = sqlc.arg(user_id)
  AND ur.school_id IS NOT DISTINCT FROM sqlc.narg(school_id)::uuid
  AND (r.school_id IS NULL OR r.school_id = ur.school_id)
ORDER BY r.name;

-- name: ListUserPermissionCodes :many
SELECT DISTINCT p.code
FROM user_roles ur
JOIN roles r ON r.id = ur.role_id AND r.deleted_at IS NULL
JOIN role_permissions rp ON rp.role_id = r.id
JOIN permissions p ON p.id = rp.permission_id
WHERE ur.user_id = sqlc.arg(user_id)
  AND ur.school_id IS NOT DISTINCT FROM sqlc.narg(school_id)::uuid
  AND (r.school_id IS NULL OR r.school_id = ur.school_id)
ORDER BY p.code;
