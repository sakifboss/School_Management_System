DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN
    ('school:read', 'school:write', 'users:read', 'users:write', 'roles:read', 'roles:write', 'audit:read'));

DELETE FROM permissions WHERE code IN
    ('school:read', 'school:write', 'users:read', 'users:write', 'roles:read', 'roles:write', 'audit:read');

DELETE FROM roles WHERE school_id IS NULL AND name IN
    ('super_admin', 'school_admin', 'teacher', 'student', 'guardian', 'accountant', 'librarian');
