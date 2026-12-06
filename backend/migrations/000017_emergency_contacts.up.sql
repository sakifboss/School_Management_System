-- Emergency contacts: each school's own numbers (office, principal, the
-- nearest police station, hospital, fire station...). The country-wide
-- numbers (999, 1098, 109) are built into the API, not stored here.
--
-- sort_order is the order the office chose (lowest first).

CREATE TABLE emergency_contacts (
    id          uuid PRIMARY KEY,
    school_id   uuid        NOT NULL REFERENCES schools (id),
    name        text        NOT NULL,
    name_bn     text        NOT NULL DEFAULT '',
    phone       text        NOT NULL,
    category    text        NOT NULL DEFAULT 'other'
                CHECK (category IN ('emergency', 'school', 'police', 'fire', 'hospital', 'ambulance', 'helpline', 'other')),
    notes       text        NOT NULL DEFAULT '',
    sort_order  integer     NOT NULL DEFAULT 0,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    deleted_at  timestamptz
);
CREATE INDEX idx_emergency_contacts_school ON emergency_contacts (school_id, sort_order) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_emergency_contacts_updated_at BEFORE UPDATE ON emergency_contacts
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- emergency:read   see the emergency numbers (every role, the portals too)
-- emergency:write  add / edit / delete / reorder the school's numbers
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000b01', 'emergency:read',  'View emergency contacts'),
    ('01920000-0000-7000-9000-000000000b02', 'emergency:write', 'Manage the school''s emergency contacts');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('emergency:read', 'emergency:write')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'emergency:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian', 'student', 'guardian');
