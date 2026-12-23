-- What a person may read in the catalog follows their roles, not the staff table of the events: a module is listed for
-- whoever holds module.list on everything, on the module, at the event that owns it, or (a published catalog module) at
-- an event the module is available to.
CREATE OR REPLACE FUNCTION exercise_readable_by(p_exercise_id uuid, p_viewer_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
                        JOIN access_holdings h ON h.user_id = p_viewer_id AND access_role_has(h.role_key, 'module.list')
               WHERE e.id = p_exercise_id
                 AND (h.event_id IS NULL
                   OR (e.scope = 1 AND h.event_id = e.owner_event_id)
                   OR (e.scope = 0 AND e.published_version_id IS NOT NULL AND e.archived_at IS NULL
                       AND exercise_available_to_event(e.id, h.event_id))))
    OR EXISTS (SELECT 1
               FROM module_access_grants g
                        JOIN users u ON u.id = p_viewer_id AND u.status = 'active' AND u.deleted_at IS NULL
               WHERE g.exercise_id = p_exercise_id
                 AND (g.expires_at IS NULL OR g.expires_at > now())
                 AND access_role_has(g.role_key, 'module.list')
                 AND ((g.subject_type = 'user' AND g.subject_id = p_viewer_id)
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                            WHERE ag.id = g.subject_id
                                                              AND ag.archived_at IS NULL
                                                              AND m.user_id = p_viewer_id))))
$$;
