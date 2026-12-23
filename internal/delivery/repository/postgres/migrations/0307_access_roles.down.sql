DROP TRIGGER event_access_grants_role_scope ON event_access_grants;
DROP TRIGGER access_grants_role_scope ON access_grants;
DROP INDEX event_access_grants_role_idx;
DROP INDEX access_grants_role_idx;
ALTER TABLE event_access_grants
    DROP CONSTRAINT event_access_grants_role_fkey;
ALTER TABLE access_grants
    DROP CONSTRAINT access_grants_role_fkey;
DROP TABLE access_role_rights;
DROP TABLE access_roles;
DROP FUNCTION access_role_rights_bump();
DROP FUNCTION access_grant_role_scope();
