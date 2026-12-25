INSERT INTO access_role_rights (role_key, right_key)
SELECT r.key, 'module.copy'
FROM access_roles r
WHERE r.key IN ('admin', 'catalog_manager')
ON CONFLICT DO NOTHING;

UPDATE access_roles
SET description = 'Works with every module; adding one to an event and giving access are the author''s'
WHERE key = 'catalog_manager';
