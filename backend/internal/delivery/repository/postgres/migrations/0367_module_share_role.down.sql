DELETE FROM module_access_grants WHERE role_key = 'module_share';
DELETE FROM access_role_rights WHERE role_key = 'module_share';
DELETE FROM access_roles WHERE key = 'module_share';
