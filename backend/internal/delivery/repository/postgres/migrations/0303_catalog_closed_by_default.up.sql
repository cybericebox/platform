-- No catalog module is open to every event any more: a new one is closed until a
-- platform admin names the events that may use it (access_level 1), limits it to
-- its origin event (2) or leaves it closed (3). Level 0 is gone from the
-- application. The constraint still accepts it, and the function below reads it
-- as closed, so that a pod of the previous release keeps writing during a
-- rolling update.

-- A module that was open to all and is connected to events stays usable in
-- exactly those events (they keep reading it and taking its new versions).
DELETE
FROM exercise_event_access
WHERE exercise_id IN (SELECT id FROM exercises WHERE access_level = 0);

INSERT INTO exercise_event_access (exercise_id, event_id)
SELECT DISTINCT ee.exercise_id, ee.event_id
FROM event_exercises ee
         JOIN exercises e ON e.id = ee.exercise_id
WHERE e.scope = 0
  AND e.access_level = 0
  AND ee.status = 0
  AND ee.detached_at IS NULL;

UPDATE exercises
SET access_level = 1
WHERE access_level = 0
  AND EXISTS (SELECT 1 FROM exercise_event_access a WHERE a.exercise_id = exercises.id);

UPDATE exercises
SET access_level = 3
WHERE access_level = 0;

ALTER TABLE exercises
    ALTER COLUMN access_level SET DEFAULT 3;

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
                   OR (e.scope = 0 AND ((e.access_level = 1 AND EXISTS (SELECT 1
                                                                        FROM exercise_event_access access
                                                                        WHERE access.exercise_id = e.id
                                                                          AND access.event_id = p_event_id))
                       OR (e.access_level = 2 AND e.origin_event_id = p_event_id)))))
$$;
