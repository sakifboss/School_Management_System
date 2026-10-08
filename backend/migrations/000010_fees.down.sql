DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE code IN ('fees:read', 'fees:write', 'payments:write', 'fees:waive'));
DELETE FROM permissions WHERE code IN ('fees:read', 'fees:write', 'payments:write', 'fees:waive');

DROP TABLE IF EXISTS payments;
DROP TABLE IF EXISTS invoice_items;
DROP TABLE IF EXISTS invoices;
DROP TABLE IF EXISTS fee_counters;
DROP TABLE IF EXISTS fee_structures;
DROP TABLE IF EXISTS fee_heads;
