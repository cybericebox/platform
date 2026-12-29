DROP TRIGGER access_role_rights_hidden_team ON access_role_rights;
DROP TRIGGER event_access_grants_hidden_team ON event_access_grants;
DROP FUNCTION hidden_team_role_changed();
DROP FUNCTION hidden_team_grant_changed();
DROP FUNCTION hidden_team_access_changed(uuid);
DROP FUNCTION hidden_team_member(uuid, uuid);
