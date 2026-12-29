DROP TRIGGER event_activity_hidden_team ON event_activity;
DROP FUNCTION hidden_team_first_act();
DROP FUNCTION hidden_team_members(uuid);
CREATE OR REPLACE FUNCTION hidden_team_member(p_event uuid, p_user uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1 FROM access_granted h
               WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.preview'))
   AND EXISTS (SELECT 1 FROM access_granted h
               WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.labs.modteam'))
$$;
DROP FUNCTION hidden_team_acted(uuid, uuid);
