-- Phase 5: daily student attendance.
CREATE TABLE student_attendance (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    -- Attendance belongs to the enrollment, not the student (CLAUDE.md rule 5).
    enrollment_id     uuid        NOT NULL REFERENCES enrollments (id),
    -- Copied from the enrollment so reports can group by section/year without
    -- reading another module's tables.
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    section_id        uuid        NOT NULL REFERENCES sections (id),
    date              date        NOT NULL,
    status            text        NOT NULL CHECK (status IN ('present', 'absent', 'late', 'leave')),
    remarks           text        NOT NULL DEFAULT '',
    marked_by         uuid,                       -- user id (no FK; kept if the user is removed)
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
-- One record per student per day.
CREATE UNIQUE INDEX uq_student_attendance_day ON student_attendance (enrollment_id, date);
CREATE INDEX idx_student_attendance_section_date ON student_attendance (school_id, section_id, date);
CREATE INDEX idx_student_attendance_enrollment_date ON student_attendance (school_id, enrollment_id, date);
CREATE TRIGGER trg_student_attendance_updated_at BEFORE UPDATE ON student_attendance
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000401', 'attendance:read',      'View attendance registers and reports'),
    ('01920000-0000-7000-9000-000000000402', 'attendance:write',     'Mark attendance for today'),
    ('01920000-0000-7000-9000-000000000403', 'attendance:edit_past', 'Change attendance of past days (audited)');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('attendance:read', 'attendance:write', 'attendance:edit_past')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('attendance:read', 'attendance:write')
WHERE r.school_id IS NULL AND r.name = 'teacher';
