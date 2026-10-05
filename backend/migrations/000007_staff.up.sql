-- Phase 4: staff, teacher assignments and class teachers.

CREATE TABLE staff (
    id             uuid PRIMARY KEY,
    school_id      uuid        NOT NULL REFERENCES schools (id),
    -- Login account, if this person signs in. Not every staff member does.
    user_id        uuid REFERENCES users (id),
    employee_code  text        NOT NULL,
    full_name      text        NOT NULL,
    full_name_bn   text        NOT NULL DEFAULT '',
    staff_type     text        NOT NULL
                   CHECK (staff_type IN ('teacher', 'admin', 'accountant', 'librarian', 'support')),
    designation    text        NOT NULL DEFAULT '',   -- "Assistant Teacher", "Head Teacher"...
    gender         text        NOT NULL CHECK (gender IN ('male', 'female', 'other')),
    phone          text        NOT NULL DEFAULT '',
    email          citext,
    date_of_birth  date,
    joining_date   date,
    nid            text        NOT NULL DEFAULT '',
    qualification  text        NOT NULL DEFAULT '',
    address        text        NOT NULL DEFAULT '',
    status         text        NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active', 'on_leave', 'resigned', 'retired')),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz
);
CREATE UNIQUE INDEX uq_staff_code ON staff (school_id, employee_code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_staff_user ON staff (user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_staff_school_type ON staff (school_id, staff_type) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_staff_updated_at BEFORE UPDATE ON staff
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Who teaches which subject to which section in which year.
CREATE TABLE teacher_subject_assignments (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    staff_id          uuid        NOT NULL REFERENCES staff (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    section_id        uuid        NOT NULL REFERENCES sections (id),
    subject_id        uuid        NOT NULL REFERENCES subjects (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
-- One teacher per subject per section per year.
CREATE UNIQUE INDEX uq_tsa_section_subject ON teacher_subject_assignments (academic_year_id, section_id, subject_id);
CREATE INDEX idx_tsa_staff_year ON teacher_subject_assignments (school_id, staff_id, academic_year_id);
CREATE INDEX idx_tsa_section ON teacher_subject_assignments (section_id);
CREATE TRIGGER trg_tsa_updated_at BEFORE UPDATE ON teacher_subject_assignments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The class teacher of a section for a year.
CREATE TABLE class_teachers (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    staff_id          uuid        NOT NULL REFERENCES staff (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    section_id        uuid        NOT NULL REFERENCES sections (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_class_teachers_section ON class_teachers (academic_year_id, section_id);
CREATE INDEX idx_class_teachers_staff_year ON class_teachers (school_id, staff_id, academic_year_id);
CREATE TRIGGER trg_class_teachers_updated_at BEFORE UPDATE ON class_teachers
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- staff:read / staff:write manage staff and assignments.
-- sections:all lifts the "teachers only see their own sections" restriction.
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000301', 'staff:read',   'View staff, teacher assignments and class teachers'),
    ('01920000-0000-7000-9000-000000000302', 'staff:write',  'Manage staff, teacher assignments and class teachers'),
    ('01920000-0000-7000-9000-000000000303', 'sections:all', 'Access every section, not only assigned ones');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('staff:read', 'staff:write', 'sections:all')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('staff:read', 'sections:all')
WHERE r.school_id IS NULL AND r.name = 'accountant';

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'sections:all'
WHERE r.school_id IS NULL AND r.name = 'librarian';
