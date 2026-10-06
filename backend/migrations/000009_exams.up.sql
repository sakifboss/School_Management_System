-- Phase 6: exams, marks and cached results.

CREATE TABLE exams (
    id                uuid PRIMARY KEY,
    school_id         uuid        NOT NULL REFERENCES schools (id),
    academic_year_id  uuid        NOT NULL REFERENCES academic_years (id),
    class_id          uuid        NOT NULL REFERENCES classes (id),
    name              text        NOT NULL,              -- "Half Yearly", "Annual"
    start_date        date,
    end_date          date,
    status            text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    published_at      timestamptz,
    published_by      uuid,                              -- user id
    created_at        timestamptz NOT NULL DEFAULT now(),
    updated_at        timestamptz NOT NULL DEFAULT now(),
    deleted_at        timestamptz,
    CONSTRAINT chk_exams_dates CHECK (end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE UNIQUE INDEX uq_exams_name ON exams (school_id, academic_year_id, class_id, name) WHERE deleted_at IS NULL;
CREATE INDEX idx_exams_lookup ON exams (school_id, academic_year_id, class_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_exams_updated_at BEFORE UPDATE ON exams
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Subjects of an exam with the marks scheme used for THIS exam (copied from
-- the subject when the exam is created, editable while no marks exist).
CREATE TABLE exam_subjects (
    id                    uuid PRIMARY KEY,
    school_id             uuid        NOT NULL REFERENCES schools (id),
    exam_id               uuid        NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
    subject_id            uuid        NOT NULL REFERENCES subjects (id),
    exam_date             date,
    is_optional           boolean     NOT NULL DEFAULT false,   -- the 4th subject
    display_order         smallint    NOT NULL DEFAULT 0,
    cq_full_marks         smallint    NOT NULL DEFAULT 0,
    cq_pass_marks         smallint    NOT NULL DEFAULT 0,
    mcq_full_marks        smallint    NOT NULL DEFAULT 0,
    mcq_pass_marks        smallint    NOT NULL DEFAULT 0,
    practical_full_marks  smallint    NOT NULL DEFAULT 0,
    practical_pass_marks  smallint    NOT NULL DEFAULT 0,
    created_at            timestamptz NOT NULL DEFAULT now(),
    updated_at            timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_exam_subjects UNIQUE (exam_id, subject_id),
    CONSTRAINT chk_exam_subjects_cq CHECK (cq_full_marks >= 0 AND cq_pass_marks BETWEEN 0 AND cq_full_marks),
    CONSTRAINT chk_exam_subjects_mcq CHECK (mcq_full_marks >= 0 AND mcq_pass_marks BETWEEN 0 AND mcq_full_marks),
    CONSTRAINT chk_exam_subjects_practical CHECK (practical_full_marks >= 0 AND practical_pass_marks BETWEEN 0 AND practical_full_marks),
    CONSTRAINT chk_exam_subjects_has_marks CHECK (cq_full_marks + mcq_full_marks + practical_full_marks > 0)
);
CREATE INDEX idx_exam_subjects_exam ON exam_subjects (school_id, exam_id);
CREATE TRIGGER trg_exam_subjects_updated_at BEFORE UPDATE ON exam_subjects
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Marks of one student (enrollment) in one exam subject. A NULL part means
-- "not entered"; is_absent means the student missed the exam (counts as F).
CREATE TABLE marks (
    id               uuid PRIMARY KEY,
    school_id        uuid        NOT NULL REFERENCES schools (id),
    exam_id          uuid        NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
    exam_subject_id  uuid        NOT NULL REFERENCES exam_subjects (id) ON DELETE CASCADE,
    enrollment_id    uuid        NOT NULL REFERENCES enrollments (id),
    section_id       uuid        NOT NULL REFERENCES sections (id),   -- copied for section grids
    cq               smallint    CHECK (cq IS NULL OR cq >= 0),
    mcq              smallint    CHECK (mcq IS NULL OR mcq >= 0),
    practical        smallint    CHECK (practical IS NULL OR practical >= 0),
    is_absent        boolean     NOT NULL DEFAULT false,
    entered_by       uuid,                                             -- user id
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_marks UNIQUE (exam_subject_id, enrollment_id)
);
CREATE INDEX idx_marks_exam_section ON marks (school_id, exam_id, section_id);
CREATE INDEX idx_marks_enrollment ON marks (enrollment_id);
CREATE TRIGGER trg_marks_updated_at BEFORE UPDATE ON marks
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Cached result per student per exam, computed by the GPA engine at publish.
-- GPA is stored in hundredths (5.00 -> 500) to avoid floating point.
CREATE TABLE results (
    id               uuid PRIMARY KEY,
    school_id        uuid        NOT NULL REFERENCES schools (id),
    exam_id          uuid        NOT NULL REFERENCES exams (id) ON DELETE CASCADE,
    enrollment_id    uuid        NOT NULL REFERENCES enrollments (id),
    section_id       uuid        NOT NULL REFERENCES sections (id),
    total_marks      integer     NOT NULL,
    full_marks       integer     NOT NULL,
    gpa_x100         smallint    NOT NULL CHECK (gpa_x100 BETWEEN 0 AND 500),
    letter_grade     text        NOT NULL,
    is_pass          boolean     NOT NULL,
    failed_subjects  smallint    NOT NULL DEFAULT 0,
    merit_position   integer,                                          -- within the section
    subjects         jsonb       NOT NULL,                             -- per-subject breakdown (marksheet)
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT uq_results UNIQUE (exam_id, enrollment_id)
);
CREATE INDEX idx_results_exam_section ON results (school_id, exam_id, section_id);
CREATE INDEX idx_results_enrollment ON results (school_id, enrollment_id);
CREATE TRIGGER trg_results_updated_at BEFORE UPDATE ON results
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000501', 'exams:read',    'View exams, marks grids and results'),
    ('01920000-0000-7000-9000-000000000502', 'exams:write',   'Create and edit exams and their subjects'),
    ('01920000-0000-7000-9000-000000000503', 'marks:write',   'Enter marks (assigned subjects only, unless sections:all)'),
    ('01920000-0000-7000-9000-000000000504', 'exams:publish', 'Publish results and unlock published exams (audited)');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('exams:read', 'exams:write', 'marks:write', 'exams:publish')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('exams:read', 'marks:write')
WHERE r.school_id IS NULL AND r.name = 'teacher';
