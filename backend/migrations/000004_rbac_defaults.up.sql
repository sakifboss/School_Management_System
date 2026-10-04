-- Built-in roles and Phase 1 permissions. Later phases add their own
-- permissions and role mappings in new migrations, so every environment
-- (dev, CI, production) gets the same RBAC data.
--
-- Fixed UUIDs keep this migration deterministic and let later migrations
-- reference roles by id.

INSERT INTO roles (id, school_id, name, description, is_system) VALUES
    ('01920000-0000-7000-8000-000000000001', NULL, 'super_admin',  'Platform administrator',          true),
    ('01920000-0000-7000-8000-000000000002', NULL, 'school_admin', 'Full access within one school',   true),
    ('01920000-0000-7000-8000-000000000003', NULL, 'teacher',      'Teaching staff',                  true),
    ('01920000-0000-7000-8000-000000000004', NULL, 'student',      'Student portal user',             true),
    ('01920000-0000-7000-8000-000000000005', NULL, 'guardian',     'Guardian portal user',            true),
    ('01920000-0000-7000-8000-000000000006', NULL, 'accountant',   'Fees and accounts staff',         true),
    ('01920000-0000-7000-8000-000000000007', NULL, 'librarian',    'Library staff',                   true);

INSERT INTO permissions (id, code, description) VALUES
    ('01920000-0000-7000-9000-000000000001', 'school:read',  'View school profile'),
    ('01920000-0000-7000-9000-000000000002', 'school:write', 'Edit school profile'),
    ('01920000-0000-7000-9000-000000000003', 'users:read',   'View user accounts'),
    ('01920000-0000-7000-9000-000000000004', 'users:write',  'Create and edit user accounts'),
    ('01920000-0000-7000-9000-000000000005', 'roles:read',   'View roles and permissions'),
    ('01920000-0000-7000-9000-000000000006', 'roles:write',  'Create roles and assign permissions'),
    ('01920000-0000-7000-9000-000000000007', 'audit:read',   'View audit logs');

-- super_admin and school_admin get every Phase 1 permission.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r CROSS JOIN permissions p
WHERE r.name IN ('super_admin', 'school_admin') AND r.school_id IS NULL;

-- Everyone else can at least see their school's profile.
INSERT INTO role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM roles r JOIN permissions p ON p.code = 'school:read'
WHERE r.name IN ('teacher', 'student', 'guardian', 'accountant', 'librarian') AND r.school_id IS NULL;
