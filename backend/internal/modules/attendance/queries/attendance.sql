-- name: ListSectionDay :many
SELECT * FROM student_attendance
WHERE school_id = $1 AND section_id = $2 AND date = $3;

-- Locks the section's rows for the day so two teachers saving at the same
-- time can't interleave (the audit "before" values stay correct).
-- name: ListSectionDayForUpdate :many
SELECT * FROM student_attendance
WHERE school_id = $1 AND section_id = $2 AND date = $3
FOR UPDATE;

-- name: UpsertAttendance :one
INSERT INTO student_attendance (id, school_id, enrollment_id, academic_year_id, section_id, date, status, remarks, marked_by)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (enrollment_id, date) DO UPDATE
SET status = EXCLUDED.status, remarks = EXCLUDED.remarks, marked_by = EXCLUDED.marked_by,
    section_id = EXCLUDED.section_id
RETURNING *;

-- Per-section counts for one day (daily summary report).
-- name: CountByStatusForDay :many
SELECT section_id, status, count(*)::bigint AS n
FROM student_attendance
WHERE school_id = $1 AND date = $2 AND section_id = ANY(sqlc.arg(section_ids)::uuid[])
GROUP BY section_id, status;

-- Per-enrollment counts in a date range (monthly report).
-- name: CountByStatusForRange :many
SELECT enrollment_id, status, count(*)::bigint AS n
FROM student_attendance
WHERE school_id = sqlc.arg(school_id) AND section_id = sqlc.arg(section_id)
  AND date BETWEEN sqlc.arg(from_date)::date AND sqlc.arg(to_date)::date
GROUP BY enrollment_id, status;

-- name: ListEnrollmentRange :many
SELECT * FROM student_attendance
WHERE school_id = sqlc.arg(school_id) AND enrollment_id = sqlc.arg(enrollment_id)
  AND date BETWEEN sqlc.arg(from_date)::date AND sqlc.arg(to_date)::date
ORDER BY date;
