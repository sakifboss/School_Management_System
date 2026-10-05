DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('students:read', 'students:write'));
DELETE FROM permissions WHERE code IN ('students:read', 'students:write');

DROP TABLE IF EXISTS student_documents;
DROP TABLE IF EXISTS enrollments;
DROP TABLE IF EXISTS student_guardians;
DROP TABLE IF EXISTS guardians;
DROP TABLE IF EXISTS student_code_counters;
DROP TABLE IF EXISTS students;
