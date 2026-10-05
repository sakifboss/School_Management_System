-- Phase 2: academic structure of a school.

CREATE TABLE academic_years (
    id          uuid PRIMARY KEY,
    school_id   uuid        NOT NULL REFERENCES schools (id),
    name        text        NOT NULL,              -- e.g. "2026"
    start_date  date        NOT NULL,
    end_date    date        NOT NULL,
    is_active   boolean     NOT NULL DEFAULT false,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz,
    CONSTRAINT chk_academic_years_dates CHECK (end_date > start_date)
);
CREATE UNIQUE INDEX uq_academic_years_name ON academic_years (school_id, name) WHERE deleted_at IS NULL;
-- At most one active year per school, enforced by the database itself.
CREATE UNIQUE INDEX uq_academic_years_one_active ON academic_years (school_id) WHERE is_active AND deleted_at IS NULL;
CREATE TRIGGER trg_academic_years_updated_at BEFORE UPDATE ON academic_years
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE classes (
    id             uuid PRIMARY KEY,
    school_id      uuid        NOT NULL REFERENCES schools (id),
    name           text        NOT NULL,           -- "Class 6", "Nursery"
    -- Sort order and promotion path: Play = -2, Nursery = -1, KG = 0, Class 1..12 = 1..12.
    numeric_level  smallint    NOT NULL CHECK (numeric_level BETWEEN -5 AND 20),
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    deleted_at     timestamptz
);
CREATE UNIQUE INDEX uq_classes_name ON classes (school_id, name) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_classes_level ON classes (school_id, numeric_level) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_classes_updated_at BEFORE UPDATE ON classes
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE sections (
    id          uuid PRIMARY KEY,
    school_id   uuid        NOT NULL REFERENCES schools (id),
    class_id    uuid        NOT NULL REFERENCES classes (id),
    name        text        NOT NULL,              -- "A", "B", "Padma"
    capacity    integer     CHECK (capacity IS NULL OR capacity > 0),
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE UNIQUE INDEX uq_sections_name ON sections (class_id, name) WHERE deleted_at IS NULL;
CREATE INDEX idx_sections_school_class ON sections (school_id, class_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_sections_updated_at BEFORE UPDATE ON sections
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Marks are split into the parts used by Bangladeshi boards. A part a subject
-- doesn't have is 0/0 (e.g. English has no MCQ or practical).
CREATE TABLE subjects (
    id                    uuid PRIMARY KEY,
    school_id             uuid        NOT NULL REFERENCES schools (id),
    code                  text        NOT NULL,   -- board code, e.g. "101"
    name                  text        NOT NULL,   -- English name
    name_bn               text        NOT NULL DEFAULT '',
    cq_full_marks         smallint    NOT NULL DEFAULT 0,
    cq_pass_marks         smallint    NOT NULL DEFAULT 0,
    mcq_full_marks        smallint    NOT NULL DEFAULT 0,
    mcq_pass_marks        smallint    NOT NULL DEFAULT 0,
    practical_full_marks  smallint    NOT NULL DEFAULT 0,
    practical_pass_marks  smallint    NOT NULL DEFAULT 0,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    deleted_at            timestamptz,
    CONSTRAINT chk_subjects_cq CHECK (cq_full_marks >= 0 AND cq_pass_marks BETWEEN 0 AND cq_full_marks),
    CONSTRAINT chk_subjects_mcq CHECK (mcq_full_marks >= 0 AND mcq_pass_marks BETWEEN 0 AND mcq_full_marks),
    CONSTRAINT chk_subjects_practical CHECK (practical_full_marks >= 0 AND practical_pass_marks BETWEEN 0 AND practical_full_marks),
    CONSTRAINT chk_subjects_has_marks CHECK (cq_full_marks + mcq_full_marks + practical_full_marks > 0)
);
CREATE UNIQUE INDEX uq_subjects_code ON subjects (school_id, code) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_subjects_updated_at BEFORE UPDATE ON subjects
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Which subjects a class studies. Optional/compulsory lives here (not on
-- subjects) because the same subject can be compulsory in one class and the
-- optional "4th subject" in another (e.g. Higher Math in Class 9).
CREATE TABLE class_subjects (
    id             uuid PRIMARY KEY,
    school_id      uuid        NOT NULL REFERENCES schools (id),
    class_id       uuid        NOT NULL REFERENCES classes (id),
    subject_id     uuid        NOT NULL REFERENCES subjects (id),
    is_optional    boolean     NOT NULL DEFAULT false,
    display_order  smallint    NOT NULL DEFAULT 0,
    created_at     timestamptz NOT NULL DEFAULT now(),
    updated_at     timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_class_subjects UNIQUE (class_id, subject_id)
);
CREATE INDEX idx_class_subjects_school_class ON class_subjects (school_id, class_id);
CREATE INDEX idx_class_subjects_subject ON class_subjects (subject_id);
CREATE TRIGGER trg_class_subjects_updated_at BEFORE UPDATE ON class_subjects
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Permissions for this module.
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000101', 'academics:read',  'View academic years, classes, sections and subjects'),
    ('01920000-0000-7000-9000-000000000102', 'academics:write', 'Manage academic years, classes, sections and subjects');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('academics:read', 'academics:write')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'academics:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian');
