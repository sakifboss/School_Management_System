-- Admin A1: school events for the calendar (holidays, exams, meetings, ...).
--
-- An event covers the days start_date..end_date (inclusive). It is either
-- all-day (start_minute and end_minute NULL) or has a time of day, stored
-- as minutes after midnight like periods.start_minute (Dhaka time).
-- audience_roles: empty = everyone in the school, else the viewer needs one
-- of those roles (same rule as notices).

CREATE TABLE events (
    id              uuid PRIMARY KEY,
    school_id       uuid        NOT NULL REFERENCES schools (id),
    title           text        NOT NULL,
    description     text        NOT NULL DEFAULT '',
    category        text        NOT NULL DEFAULT 'other'
                    CHECK (category IN ('holiday', 'exam', 'meeting', 'sports', 'cultural', 'academic', 'other')),
    start_date      date        NOT NULL,
    end_date        date        NOT NULL,
    start_minute    smallint    CHECK (start_minute BETWEEN 0 AND 1439),
    end_minute      smallint    CHECK (end_minute BETWEEN 1 AND 1440),
    location        text        NOT NULL DEFAULT '',
    audience_roles  text[]      NOT NULL DEFAULT '{}',
    created_by      uuid,                                -- user id (no FK: kept even if the user is removed)
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    CHECK (end_date >= start_date),
    CHECK ((start_minute IS NULL) = (end_minute IS NULL)),
    -- On a one-day event the end time must come after the start time.
    CHECK (start_minute IS NULL OR end_date > start_date OR end_minute > start_minute)
);
-- Calendar queries look for events overlapping a date range.
CREATE INDEX idx_events_dates ON events (school_id, start_date, end_date) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_events_updated_at BEFORE UPDATE ON events
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- events:read   see the calendar (events targeted at the viewer)
-- events:write  create / edit / delete events, see every event
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000901', 'events:read',  'View the school calendar'),
    ('01920000-0000-7000-9000-000000000902', 'events:write', 'Create, edit and delete calendar events');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('events:read', 'events:write')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

-- Everyone else reads the calendar, the portal roles included.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'events:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian', 'student', 'guardian');
