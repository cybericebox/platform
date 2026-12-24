-- An export carries a module out with its flags and solutions, as a copy does: the administrator and catalog roles
-- export no module they were not given. It stays with the author, with whoever was given the right on the module, with
-- the organisers of an event for its own modules, and with full access.
DELETE
FROM access_role_rights
WHERE role_key IN ('admin', 'catalog_manager')
  AND right_key IN ('module.export', 'module.export.secrets');

UPDATE access_roles
SET description = 'Works with every module; copying and exporting one, adding it to an event and giving access are the author''s'
WHERE key = 'catalog_manager';
