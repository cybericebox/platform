INSERT INTO access_role_rights (role_key, right_key)
VALUES ('admin', 'module.elevation.decide'),
       ('catalog_manager', 'module.elevation.decide')
ON CONFLICT DO NOTHING;
DROP FUNCTION access_role_has(text, text);
DROP VIEW access_holdings;
DROP VIEW access_granted;
