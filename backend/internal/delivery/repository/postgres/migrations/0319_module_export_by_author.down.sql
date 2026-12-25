INSERT INTO access_role_rights (role_key, right_key)
SELECT r.key, x.right_key
FROM access_roles r
         JOIN (VALUES ('admin', 'module.export'),
                      ('catalog_manager', 'module.export'),
                      ('catalog_manager', 'module.export.secrets')) AS x(role_key, right_key) ON x.role_key = r.key
ON CONFLICT DO NOTHING;

UPDATE access_roles
SET description = 'Works with every module; copying one, adding it to an event and giving access are the author''s'
WHERE key = 'catalog_manager';
