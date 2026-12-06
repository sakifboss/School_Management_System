DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'portal:student');
DELETE FROM permissions WHERE code = 'portal:student';

ALTER TABLE students DROP COLUMN IF EXISTS photo_key;
DROP INDEX IF EXISTS uq_students_user;
ALTER TABLE students DROP COLUMN IF EXISTS user_id;
