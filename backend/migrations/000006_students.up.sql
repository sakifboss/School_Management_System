-- Phase 3: students, guardians and enrollments.

CREATE TABLE students (
    id                     uuid PRIMARY KEY,
    school_id              uuid        NOT NULL REFERENCES schools (id),
    student_code           text        NOT NULL,             -- admission number
    full_name              text        NOT NULL,
    full_name_bn           text        NOT NULL DEFAULT '',
    date_of_birth          date,
    gender                 text        NOT NULL CHECK (gender IN ('male', 'female', 'other')),
    blood_group            text        NOT NULL DEFAULT ''
                           CHECK (blood_group IN ('', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-')),
    religion               text        NOT NULL DEFAULT '',
    birth_registration_no  text        NOT NULL DEFAULT '',  -- 17-digit BD birth registration
    phone                  text        NOT NULL DEFAULT '',
    email                  citext,
    present_address        text        NOT NULL DEFAULT '',
    permanent_address      text        NOT NULL DEFAULT '',
    admission_date         date        NOT NULL DEFAULT CURRENT_DATE,
    status                 text        NOT NULL DEFAULT 'active'
                           CHECK (status IN ('active', 'transferred', 'graduated', 'dropped')),
    created_at             timestamptz NOT NULL DEFAULT now(),
    updated_at             timestamptz NOT NULL DEFAULT now(),
    deleted_at             timestamptz
);
CREATE UNIQUE INDEX uq_students_code ON students (school_id, student_code) WHERE deleted_at IS NULL;
CREATE INDEX idx_students_school_status ON students (school_id, status) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_students_updated_at BEFORE UPDATE ON students
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Per-school, per-year counter for auto-generated admission numbers (20260001...).
CREATE TABLE student_code_counters (
    school_id   uuid        NOT NULL REFERENCES schools (id),
    year        integer     NOT NULL,
    last_value  integer     NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (school_id, year)
);
CREATE TRIGGER trg_student_code_counters_updated_at BEFORE UPDATE ON student_code_counters
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE guardians (
    id            uuid PRIMARY KEY,
    school_id     uuid        NOT NULL REFERENCES schools (id),
    full_name     text        NOT NULL,
    full_name_bn  text        NOT NULL DEFAULT '',
    phone         text        NOT NULL,                     -- main channel (SMS)
    email         citext,
    occupation    text        NOT NULL DEFAULT '',
    nid           text        NOT NULL DEFAULT '',
    address       text        NOT NULL DEFAULT '',
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    deleted_at    timestamptz
);
-- One guardian record per phone per school, so siblings share a guardian.
CREATE UNIQUE INDEX uq_guardians_phone ON guardians (school_id, phone) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_guardians_updated_at BEFORE UPDATE ON guardians
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE student_guardians (
    student_id   uuid        NOT NULL REFERENCES students (id),
    guardian_id  uuid        NOT NULL REFERENCES guardians (id),
    school_id    uuid        NOT NULL REFERENCES schools (id),
    relation     text        NOT NULL
                 CHECK (relation IN ('father', 'mother', 'guardian', 'brother', 'sister', 'uncle', 'aunt', 'grandparent', 'other')),
    is_primary   boolean     NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, guardian_id)
);
-- Exactly one primary guardian per student (the one who gets SMS).
CREATE UNIQUE INDEX uq_student_guardians_primary ON student_guardians (student_id) WHERE is_primary;
CREATE INDEX idx_student_guardians_guardian ON student_guardians (guardian_id);
CREATE INDEX idx_student_guardians_school ON student_guardians (school_id);
CREATE TRIGGER trg_student_guardians_updated_at BEFORE UPDATE ON student_guardians
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- The only link between a student and a class (CLAUDE.md rule 5).
-- Attendance, results and fees reference enrollments.id.
CREATE TABLE enrollments (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    student_id        uuid        NOT NULL REFERENCES students (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    section_id        uuid        NOT NULL REFERENCES sections (id),
    roll              integer     NOT NULL CHECK (roll > 0),
    status            text        NOT NULL DEFAULT 'active'
                      CHECK (status IN ('active', 'promoted', 'completed', 'transferred', 'dropped')),
    promoted_from_id  uuid REFERENCES enrollments (id),
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    deleted_at        timestamptz
);
-- A student is enrolled at most once per academic year.
CREATE UNIQUE INDEX uq_enrollments_student_year ON enrollments (student_id, academic_year_id) WHERE deleted_at IS NULL;
-- Roll numbers are unique within a section for a year.
CREATE UNIQUE INDEX uq_enrollments_roll ON enrollments (academic_year_id, section_id, roll) WHERE deleted_at IS NULL;
CREATE INDEX idx_enrollments_lookup ON enrollments (school_id, academic_year_id, class_id, section_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_enrollments_student ON enrollments (student_id);
CREATE TRIGGER trg_enrollments_updated_at BEFORE UPDATE ON enrollments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE student_documents (
    id            uuid PRIMARY KEY,
    school_id     uuid        NOT NULL REFERENCES schools (id),
    student_id    uuid        NOT NULL REFERENCES students (id),
    kind          text        NOT NULL
                  CHECK (kind IN ('birth_certificate', 'photo', 'transfer_certificate', 'marksheet', 'other')),
    file_name     text        NOT NULL,
    content_type  text        NOT NULL,
    size_bytes    bigint      NOT NULL CHECK (size_bytes > 0),
    storage_key   text        NOT NULL UNIQUE,
    uploaded_by   uuid,                                   -- user id (no FK: kept even if the user is removed)
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    deleted_at    timestamptz
);
CREATE INDEX idx_student_documents_student ON student_documents (school_id, student_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_student_documents_updated_at BEFORE UPDATE ON student_documents
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000201', 'students:read',  'View students, guardians and enrollments'),
    ('01920000-0000-7000-9000-000000000202', 'students:write', 'Admit, edit, import and promote students');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('students:read', 'students:write')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'students:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian');
