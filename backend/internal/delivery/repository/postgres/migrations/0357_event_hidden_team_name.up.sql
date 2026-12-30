-- The hidden team of the organisers is stored under a reserved name: wherever a team is named, it is named as such.
CREATE OR REPLACE FUNCTION event_team_public_name(p_individual boolean, p_event_id uuid, p_captain_id uuid, p_name text)
    RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT CASE
           WHEN p_name = 'moderators:' || p_event_id::text THEN 'Команда організаторів'
           WHEN p_individual THEN COALESCE(event_participant_public_name(p_event_id, p_captain_id), p_name)
           ELSE p_name END
$$;
