-- name: CreateRefreshToken :one
INSERT INTO refresh_tokens (id, user_id, school_id, token_hash, family_id, expires_at, user_agent, ip)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
RETURNING *;

-- FOR UPDATE locks the row so two concurrent refreshes with the same token
-- cannot both succeed.
-- name: GetRefreshTokenForUpdate :one
SELECT * FROM refresh_tokens
WHERE token_hash = $1
FOR UPDATE;

-- name: RotateRefreshToken :exec
UPDATE refresh_tokens SET revoked_at = now(), replaced_by = sqlc.arg(replaced_by)
WHERE id = sqlc.arg(id) AND revoked_at IS NULL;

-- name: RevokeRefreshTokenFamily :exec
UPDATE refresh_tokens SET revoked_at = now()
WHERE family_id = $1 AND revoked_at IS NULL;

-- Revokes every session of a user except the given family (pass a random
-- UUID to revoke all).
-- name: RevokeUserRefreshTokensExceptFamily :exec
UPDATE refresh_tokens SET revoked_at = now()
WHERE user_id = sqlc.arg(user_id)
  AND family_id <> sqlc.arg(keep_family_id)
  AND revoked_at IS NULL;

-- name: CreatePasswordResetToken :exec
INSERT INTO password_reset_tokens (id, user_id, school_id, token_hash, expires_at)
VALUES ($1, $2, $3, $4, $5);

-- name: GetPasswordResetTokenForUpdate :one
SELECT * FROM password_reset_tokens
WHERE token_hash = $1
FOR UPDATE;

-- name: MarkPasswordResetTokenUsed :exec
UPDATE password_reset_tokens SET used_at = now()
WHERE id = $1;

-- Invalidate older outstanding reset links when a new one is issued or used.
-- name: InvalidateUserPasswordResetTokens :exec
UPDATE password_reset_tokens SET used_at = now()
WHERE user_id = $1 AND used_at IS NULL;
