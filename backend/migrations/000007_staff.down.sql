DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('staff:read', 'staff:write', 'sections:all'));
DELETE FROM permissions WHERE code IN ('staff:read', 'staff:write', 'sections:all');

DROP TABLE IF EXISTS class_teachers;
DROP TABLE IF EXISTS teacher_subject_assignments;
DROP TABLE IF EXISTS staff;
