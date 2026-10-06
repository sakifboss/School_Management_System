DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('exams:read', 'exams:write', 'marks:write', 'exams:publish'));
DELETE FROM permissions WHERE code IN ('exams:read', 'exams:write', 'marks:write', 'exams:publish');

DROP TABLE IF EXISTS results;
DROP TABLE IF EXISTS marks;
DROP TABLE IF EXISTS exam_subjects;
DROP TABLE IF EXISTS exams;
