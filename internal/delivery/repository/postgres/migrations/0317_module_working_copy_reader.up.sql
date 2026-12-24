-- Whether a grant on a module (the person's own or through a group) opens its working copy to them (module.open.full:
-- owner, editor, reader). The catalog list shows them that copy and the real status, as the card of the module does;
-- whoever only uses the module sees what is published.
CREATE FUNCTION exercise_draft_open_to(p_exercise_id uuid, p_viewer_id uuid)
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
                 AND access_role_has(g.role_key, 'module.open.full')
                 AND ((g.subject_type = 'user' AND g.subject_id = p_viewer_id)
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                            WHERE ag.id = g.subject_id
                                                              AND ag.archived_at IS NULL
                                                              AND m.user_id = p_viewer_id))))
$$;
