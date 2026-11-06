DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('timetable:read', 'timetable:write'));
DELETE FROM permissions WHERE code IN ('timetable:read', 'timetable:write');

DROP TABLE IF EXISTS timetable_entries;
DROP TABLE IF EXISTS rooms;
DROP TABLE IF EXISTS periods;
