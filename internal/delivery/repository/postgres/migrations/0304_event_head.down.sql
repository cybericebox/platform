DROP TRIGGER event_access_grants_head_alive ON event_access_grants;
DROP FUNCTION access_refuse_deleted_head();
DROP TRIGGER users_keep_event_head ON users;
DROP FUNCTION access_keep_event_head();
DROP INDEX event_staff_invitations_one_head_idx;
