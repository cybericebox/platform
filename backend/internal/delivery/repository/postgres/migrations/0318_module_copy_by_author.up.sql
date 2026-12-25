-- A copy takes the content of a module, flags and solutions included, out of its author's hands: the administrator and
-- catalog roles copy no module they were not given. It stays with the author, with whoever was given the right on the
-- module, and with full access.
DELETE
FROM access_role_rights
WHERE role_key IN ('admin', 'catalog_manager')
  AND right_key = 'module.copy';

UPDATE access_roles
SET description = 'Works with every module; copying one, adding it to an event and giving access are the author''s'
WHERE key = 'catalog_manager';
