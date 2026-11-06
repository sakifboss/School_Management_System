-- Phase 9: timetable (class routine).
--
--   periods            the school's bell schedule (same every working day)
--   rooms              class rooms, labs
--   timetable_entries  one class: day x period x section -> subject, teacher, room
--
-- One slot (year + day + period) can hold a section, a teacher and a room
-- only once. The service checks first to name the clash; the unique indexes
-- below make it hold even when two people save at the same moment.

CREATE TABLE periods (
    id           uuid PRIMARY KEY,
    school_id    uuid        NOT NULL REFERENCES schools (id),
    name         text        NOT NULL,
    start_minute smallint    NOT NULL CHECK (start_minute BETWEEN 0 AND 1439), -- minutes after midnight (Dhaka)
    end_minute   smallint    NOT NULL CHECK (end_minute BETWEEN 1 AND 1440),
    is_break     boolean     NOT NULL DEFAULT false,                           -- tiffin: no classes
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now(),
    deleted_at   timestamptz,
    CHECK (end_minute > start_minute)
);
CREATE UNIQUE INDEX uq_periods_name ON periods (school_id, lower(name)) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_periods_updated_at BEFORE UPDATE ON periods
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE rooms (
    id         uuid PRIMARY KEY,
    school_id  uuid        NOT NULL REFERENCES schools (id),
    name       text        NOT NULL,
    capacity   integer     CHECK (capacity IS NULL OR capacity > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    deleted_at timestamptz
);
CREATE UNIQUE INDEX uq_rooms_name ON rooms (school_id, lower(name)) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_rooms_updated_at BEFORE UPDATE ON rooms
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Entries are routine settings, not records of something that happened, so
-- they are deleted for real (moving a class = updating its slot).
CREATE TABLE timetable_entries (
    id               uuid PRIMARY KEY,
    school_id        uuid        NOT NULL REFERENCES schools (id),
    academic_year_id uuid        NOT NULL REFERENCES academic_years (id),
    day              text        NOT NULL CHECK (day IN ('sat', 'sun', 'mon', 'tue', 'wed', 'thu', 'fri')),
    period_id        uuid        NOT NULL REFERENCES periods (id),
    section_id       uuid        NOT NULL REFERENCES sections (id),
    subject_id       uuid        NOT NULL REFERENCES subjects (id),
    staff_id         uuid        NOT NULL REFERENCES staff (id),
    room_id          uuid        REFERENCES rooms (id),
    created_at       timestamptz NOT NULL DEFAULT now(),
    updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX uq_timetable_section ON timetable_entries (school_id, academic_year_id, day, period_id, section_id);
CREATE UNIQUE INDEX uq_timetable_teacher ON timetable_entries (school_id, academic_year_id, day, period_id, staff_id);
CREATE UNIQUE INDEX uq_timetable_room ON timetable_entries (school_id, academic_year_id, day, period_id, room_id)
    WHERE room_id IS NOT NULL;
CREATE INDEX idx_timetable_staff ON timetable_entries (school_id, academic_year_id, staff_id);
CREATE INDEX idx_timetable_room ON timetable_entries (school_id, academic_year_id, room_id);
CREATE TRIGGER trg_timetable_entries_updated_at BEFORE UPDATE ON timetable_entries
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- timetable:read  see routines (by section, teacher or room) and the PDF
-- timetable:write set up periods and rooms, add / move / remove classes
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000801', 'timetable:read',  'View class routines'),
    ('01920000-0000-7000-9000-000000000802', 'timetable:write', 'Edit periods, rooms and class routines');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('timetable:read', 'timetable:write')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'timetable:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian');
