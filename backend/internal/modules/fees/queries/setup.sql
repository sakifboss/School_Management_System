-- name: CreateFeeHead :one
INSERT INTO fee_heads (id, school_id, name, name_bn)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: GetFeeHead :one
SELECT * FROM fee_heads
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListFeeHeads :many
SELECT * FROM fee_heads
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY name;

-- name: UpdateFeeHead :one
UPDATE fee_heads SET name = $3, name_bn = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteFeeHead :exec
UPDATE fee_heads SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CountStructuresUsingHead :one
SELECT count(*) FROM fee_structures
WHERE fee_head_id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CreateFeeStructure :one
INSERT INTO fee_structures (id, school_id, academic_year_id, class_id, fee_head_id, amount_poisha, frequency)
VALUES ($1, $2, $3, $4, $5, $6, $7)
RETURNING *;

-- name: GetFeeStructure :one
SELECT * FROM fee_structures
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: ListFeeStructures :many
SELECT * FROM fee_structures
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id) AND deleted_at IS NULL
  AND (sqlc.narg(class_id)::uuid IS NULL OR class_id = sqlc.narg(class_id))
ORDER BY class_id, frequency, created_at;

-- name: UpdateFeeStructure :one
UPDATE fee_structures SET amount_poisha = $3, frequency = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteFeeStructure :exec
UPDATE fee_structures SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- Atomically bumps a per-school, per-kind, per-year counter.
-- name: NextFeeNumber :one
INSERT INTO fee_counters (school_id, kind, year, last_value)
VALUES ($1, $2, $3, 1)
ON CONFLICT (school_id, kind, year) DO UPDATE SET last_value = fee_counters.last_value + 1
RETURNING last_value;
