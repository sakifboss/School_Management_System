DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('notices:read', 'notices:write', 'dashboard:admin'));
DELETE FROM permissions WHERE code IN ('notices:read', 'notices:write', 'dashboard:admin');

DROP TABLE IF EXISTS notice_attachments;
DROP TABLE IF EXISTS notices;
