-- Parents panel P1: a guardian can have a login (role "guardian"), and the
-- portal:guardian permission opens the /parent/* endpoints.
ALTER TABLE guardians ADD COLUMN user_id uuid REFERENCES users (id);
CREATE UNIQUE INDEX uq_guardians_user ON guardians (school_id, user_id) WHERE user_id IS NOT NULL AND deleted_at IS NULL;

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000a02', 'portal:guardian', 'Parents panel: linked children''s profile, attendance and routine');

INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id FROM roles r JOIN permissions p ON p.code = 'portal:guardian'
WHERE r.school_id IS NULL AND r.name = 'guardian';
