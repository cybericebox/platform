-- The levels of the existing modules are not restored: who was open to all is not recorded.
ALTER TABLE exercises
    ALTER COLUMN access_level SET DEFAULT 0;

CREATE OR REPLACE FUNCTION exercise_available_to_event(p_exercise_id uuid, p_event_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
               WHERE e.id = p_exercise_id
                 AND ((e.scope = 1 AND e.owner_event_id = p_event_id)
                   OR (e.scope = 0 AND (e.access_level = 0
                       OR (e.access_level = 1 AND EXISTS (SELECT 1
                                                          FROM exercise_event_access access
                                                          WHERE access.exercise_id = e.id
                                                            AND access.event_id = p_event_id))
                       OR (e.access_level = 2 AND e.origin_event_id = p_event_id)))))
$$;
