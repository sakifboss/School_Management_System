DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code = 'portal:guardian');
DELETE FROM permissions WHERE code = 'portal:guardian';

DROP INDEX IF EXISTS uq_guardians_user;
ALTER TABLE guardians DROP COLUMN IF EXISTS user_id;
