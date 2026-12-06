-- Student panel S1: student logins, student photos and the student panel permission.

-- A student's login (role "student"), created by the office. One login per
-- student and one student per login.
ALTER TABLE students ADD COLUMN user_id uuid REFERENCES users (id);
CREATE UNIQUE INDEX uq_students_user ON students (school_id, user_id)
    WHERE user_id IS NOT NULL AND deleted_at IS NULL;

-- The student's photo in storage (stored_files with the default driver).
ALTER TABLE students ADD COLUMN photo_key text;

-- portal:student  the student panel: the caller's OWN profile, attendance,
--                 routine and dashboard (/student/*). The records are always
--                 found from the login, never from an id in the request.
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000a01', 'portal:student', 'Student panel: own profile, attendance and routine');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'portal:student'
WHERE r.school_id IS NULL AND r.name = 'student';
