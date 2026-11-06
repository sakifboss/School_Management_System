-- ---------------------------------------------------------------- periods

-- name: ListPeriods :many
SELECT * FROM periods
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY start_minute, name;

-- name: GetPeriod :one
SELECT * FROM periods
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CreatePeriod :one
INSERT INTO periods (id, school_id, name, start_minute, end_minute, is_break)
VALUES ($1, $2, $3, $4, $5, $6)
RETURNING *;

-- name: UpdatePeriod :one
UPDATE periods SET name = $3, start_minute = $4, end_minute = $5, is_break = $6
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeletePeriod :execrows
UPDATE periods SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CountPeriodEntries :one
SELECT count(*) FROM timetable_entries WHERE school_id = $1 AND period_id = $2;

-- ---------------------------------------------------------------- rooms

-- name: ListRooms :many
SELECT * FROM rooms
WHERE school_id = $1 AND deleted_at IS NULL
ORDER BY name;

-- name: GetRoom :one
SELECT * FROM rooms
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CreateRoom :one
INSERT INTO rooms (id, school_id, name, capacity)
VALUES ($1, $2, $3, $4)
RETURNING *;

-- name: UpdateRoom :one
UPDATE rooms SET name = $3, capacity = $4
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL
RETURNING *;

-- name: SoftDeleteRoom :execrows
UPDATE rooms SET deleted_at = now()
WHERE id = $1 AND school_id = $2 AND deleted_at IS NULL;

-- name: CountRoomEntries :one
SELECT count(*) FROM timetable_entries WHERE school_id = $1 AND room_id = $2;

-- ---------------------------------------------------------------- entries

-- name: GetEntry :one
SELECT * FROM timetable_entries WHERE id = $1 AND school_id = $2;

-- name: CreateEntry :one
INSERT INTO timetable_entries (id, school_id, academic_year_id, day, period_id, section_id, subject_id, staff_id, room_id)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
RETURNING *;

-- name: UpdateEntry :one
UPDATE timetable_entries
SET day = $3, period_id = $4, section_id = $5, subject_id = $6, staff_id = $7, room_id = $8
WHERE id = $1 AND school_id = $2
RETURNING *;

-- name: DeleteEntry :execrows
DELETE FROM timetable_entries WHERE id = $1 AND school_id = $2;

-- One routine: a section's, a teacher's or a room's (exactly one is set).
-- name: ListEntries :many
SELECT * FROM timetable_entries
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id)
  AND (sqlc.narg(section_id)::uuid IS NULL OR section_id = sqlc.narg(section_id))
  AND (sqlc.narg(staff_id)::uuid IS NULL OR staff_id = sqlc.narg(staff_id))
  AND (sqlc.narg(room_id)::uuid IS NULL OR room_id = sqlc.narg(room_id))
ORDER BY day, period_id;

-- Entries in the same slot that share the section, the teacher or the room
-- (the one being moved, if any, is left out).
-- name: FindClashes :many
SELECT * FROM timetable_entries
WHERE school_id = sqlc.arg(school_id) AND academic_year_id = sqlc.arg(academic_year_id)
  AND day = sqlc.arg(day) AND period_id = sqlc.arg(period_id)
  AND (sqlc.narg(exclude_id)::uuid IS NULL OR id <> sqlc.narg(exclude_id))
  AND (section_id = sqlc.arg(section_id) OR staff_id = sqlc.arg(staff_id)
       OR (sqlc.narg(room_id)::uuid IS NOT NULL AND room_id = sqlc.narg(room_id)));
