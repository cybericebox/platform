-- Whether a person works on a module by a grant on it (their own or through a group): they may edit it. The catalog list
-- shows them its working copy and real status, as the card of the module does; whoever only reads or uses the module
-- sees what is published.
CREATE FUNCTION exercise_worked_on_by(p_exercise_id uuid, p_viewer_id uuid)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM module_access_grants g
                        JOIN users u ON u.id = p_viewer_id AND u.status = 'active' AND u.deleted_at IS NULL
               WHERE g.exercise_id = p_exercise_id
                 AND (g.expires_at IS NULL OR g.expires_at > now())
                 AND access_role_has(g.role_key, 'module.edit')
                 AND ((g.subject_type = 'user' AND g.subject_id = p_viewer_id)
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                            WHERE ag.id = g.subject_id
                                                              AND ag.archived_at IS NULL
                                                              AND m.user_id = p_viewer_id))))
$$;
