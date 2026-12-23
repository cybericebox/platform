CREATE OR REPLACE FUNCTION exercise_readable_by(p_exercise_id uuid, p_viewer_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
               JOIN event_managers member ON member.user_id = p_viewer_id
               WHERE e.id = p_exercise_id
                 AND ((e.scope = 1 AND e.owner_event_id = member.event_id)
                   OR (e.scope = 0 AND e.published_version_id IS NOT NULL AND e.archived_at IS NULL
                       AND exercise_available_to_event(e.id, member.event_id))))
$$;
