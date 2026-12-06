DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('events:read', 'events:write'));
DELETE FROM permissions WHERE code IN ('events:read', 'events:write');

DROP TABLE IF EXISTS events;
