-- A role of the platform that holds both rights lets its people play for the hidden team too. They are its members once
-- they have opened or sent something as that team; the people of the event roles are members from the start.

-- What the person has done as the hidden team of the event.
CREATE FUNCTION hidden_team_acted(p_event uuid, p_user uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1 FROM event_teams t
               WHERE t.event_id = p_event AND t.moderators
                 AND (EXISTS (SELECT 1 FROM event_activity a
                              WHERE a.event_id = p_event AND a.team_id = t.id AND a.user_id = p_user)
                   OR EXISTS (SELECT 1 FROM challenge_attempts c
                              WHERE c.event_team_id = t.id AND c.user_id = p_user)
                   OR EXISTS (SELECT 1 FROM team_challenge_hint_unlocks u
                              WHERE u.event_team_id = t.id AND u.unlocked_by = p_user)))
$$;

CREATE OR REPLACE FUNCTION hidden_team_member(p_event uuid, p_user uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT (EXISTS (SELECT 1 FROM access_granted h
                WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.preview'))
    AND EXISTS (SELECT 1 FROM access_granted h
                WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.labs.modteam')))
    OR (EXISTS (SELECT 1 FROM access_granted h
                WHERE (h.event_id = p_event OR h.event_id IS NULL) AND h.user_id = p_user
                  AND access_role_has(h.role_key, 'event.preview'))
    AND EXISTS (SELECT 1 FROM access_granted h
                WHERE (h.event_id = p_event OR h.event_id IS NULL) AND h.user_id = p_user
                  AND access_role_has(h.role_key, 'event.labs.modteam'))
    AND hidden_team_acted(p_event, p_user))
$$;

-- Who may be a member: the people of the event roles and those who have acted as the team.
CREATE FUNCTION hidden_team_members(p_event uuid) RETURNS SETOF uuid
    LANGUAGE sql
    STABLE
AS
$$
SELECT c.user_id
FROM (SELECT h.user_id FROM access_granted h WHERE h.event_id = p_event
      UNION
      SELECT a.user_id FROM event_activity a
               JOIN event_teams t ON t.id = a.team_id AND t.moderators
      WHERE a.event_id = p_event AND a.user_id IS NOT NULL
      UNION
      SELECT c.user_id FROM challenge_attempts c
               JOIN event_teams t ON t.id = c.event_team_id AND t.moderators
      WHERE c.event_id = p_event) c
WHERE hidden_team_member(p_event, c.user_id)
$$;

-- The first thing a person of a platform role does as the team makes them a member: their client is asked for.
CREATE FUNCTION hidden_team_first_act() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF NEW.user_id IS NOT NULL
        AND EXISTS (SELECT 1 FROM event_teams t WHERE t.id = NEW.team_id AND t.moderators)
        AND NOT EXISTS (SELECT 1 FROM event_activity a
                        WHERE a.event_id = NEW.event_id AND a.team_id = NEW.team_id AND a.user_id = NEW.user_id AND a.id <> NEW.id)
        AND NOT EXISTS (SELECT 1 FROM access_granted h WHERE h.event_id = NEW.event_id AND h.user_id = NEW.user_id) THEN
        PERFORM hidden_team_access_changed(NEW.event_id);
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER event_activity_hidden_team
    AFTER INSERT
    ON event_activity
    FOR EACH ROW
EXECUTE FUNCTION hidden_team_first_act();
