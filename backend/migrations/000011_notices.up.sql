-- Phase 8: notices (notice board) with targeting and attachments.
--
-- Targeting (all conditions must match for a viewer):
--   audience_roles  empty = every role, else the viewer needs one of them
--   class_id        NULL = whole school, else people of that class
--   section_id      NULL = whole class, else people of that section
-- A notice is visible from publish_at until expires_at (NULL = never).

CREATE TABLE notices (
    id              uuid PRIMARY KEY,
    school_id       uuid        NOT NULL REFERENCES schools (id),
    title           text        NOT NULL,
    body            text        NOT NULL DEFAULT '',
    audience_roles  text[]      NOT NULL DEFAULT '{}',
    class_id        uuid        REFERENCES classes (id),
    section_id      uuid        REFERENCES sections (id),
    publish_at      timestamptz NOT NULL DEFAULT now(),
    expires_at      timestamptz,
    is_pinned       boolean     NOT NULL DEFAULT false,
    created_by      uuid,                                -- user id (no FK: kept even if the user is removed)
    created_at      timestamptz NOT NULL DEFAULT now(),
    updated_at      timestamptz NOT NULL DEFAULT now(),
    deleted_at      timestamptz,
    CHECK (section_id IS NULL OR class_id IS NOT NULL),
    CHECK (expires_at IS NULL OR expires_at > publish_at)
);
CREATE INDEX idx_notices_feed ON notices (school_id, publish_at DESC) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_notices_updated_at BEFORE UPDATE ON notices
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE notice_attachments (
    id            uuid PRIMARY KEY,
    school_id     uuid        NOT NULL REFERENCES schools (id),
    notice_id     uuid        NOT NULL REFERENCES notices (id),
    file_name     text        NOT NULL,
    content_type  text        NOT NULL,
    size_bytes    bigint      NOT NULL CHECK (size_bytes > 0),
    storage_key   text        NOT NULL UNIQUE,
    uploaded_by   uuid,
    created_at    timestamptz NOT NULL DEFAULT now(),
    updated_at    timestamptz NOT NULL DEFAULT now(),
    deleted_at    timestamptz
);
CREATE INDEX idx_notice_attachments_notice ON notice_attachments (school_id, notice_id) WHERE deleted_at IS NULL;
CREATE TRIGGER trg_notice_attachments_updated_at BEFORE UPDATE ON notice_attachments
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- notices:read   see the notice board (targeted notices only)
-- notices:write  create / edit / delete notices, see drafts and scheduled ones
-- dashboard:admin the school-wide admin dashboard
INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000701', 'notices:read',    'Read the notice board'),
    ('01920000-0000-7000-9000-000000000702', 'notices:write',   'Create, edit and delete notices'),
    ('01920000-0000-7000-9000-000000000703', 'dashboard:admin', 'View the school-wide admin dashboard');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code IN ('notices:read', 'notices:write', 'dashboard:admin')
WHERE r.school_id IS NULL AND r.name IN ('super_admin', 'school_admin');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'notices:read'
WHERE r.school_id IS NULL AND r.name IN ('teacher', 'accountant', 'librarian');
