-- «May give access»: a role added beside «Editor» on one module. Its holder adds and removes people and groups with the
-- three levels of the access dialog; what exactly they may do is judged by the use case, this role only holds the right.
INSERT INTO access_roles (key, name, description, kind, builtin, system)
VALUES ('module_share', 'Can give access', 'Gives others access to a module; added to the editor role', 'module', false, true);

INSERT INTO access_role_rights (role_key, right_key)
VALUES ('module_share', 'module.list'),
       ('module_share', 'module.access.grant');
