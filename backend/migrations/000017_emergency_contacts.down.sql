DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('emergency:read', 'emergency:write'));
DELETE FROM permissions WHERE code IN ('emergency:read', 'emergency:write');

DROP TABLE IF EXISTS emergency_contacts;
