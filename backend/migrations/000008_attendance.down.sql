DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('attendance:read', 'attendance:write', 'attendance:edit_past'));
DELETE FROM permissions WHERE code IN ('attendance:read', 'attendance:write', 'attendance:edit_past');

DROP TABLE IF EXISTS student_attendance;
