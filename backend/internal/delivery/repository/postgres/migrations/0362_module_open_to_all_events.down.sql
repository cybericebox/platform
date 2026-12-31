DELETE FROM notification_in_app_templates WHERE notification_type = 'exercise.proposal.returned';

CREATE OR REPLACE FUNCTION exercise_usable_by(p_exercise_id uuid, p_user_id uuid, p_event_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
               WHERE e.id = p_exercise_id
                 AND ((e.scope = 1 AND e.owner_event_id = p_event_id)
                   OR (e.scope = 0 AND (EXISTS (SELECT 1
                                                FROM access_holdings h
                                                WHERE h.user_id = p_user_id
                                                  AND h.event_id IS NULL
                                                  AND access_role_has(h.role_key, 'module.use'))
                       OR EXISTS (SELECT 1
                                  FROM module_access_grants g
                                           JOIN users u ON u.id = p_user_id AND u.status = 'active' AND u.deleted_at IS NULL
                                  WHERE g.exercise_id = e.id
                                    AND (g.expires_at IS NULL OR g.expires_at > now())
                                    AND access_role_has(g.role_key, 'module.use')
                                    AND ((g.subject_type = 'user' AND g.subject_id = p_user_id)
                                      OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                                               FROM access_groups ag
                                                                                        JOIN access_group_members m ON m.group_id = ag.id
                                                                               WHERE ag.id = g.subject_id
                                                                                 AND ag.archived_at IS NULL
                                                                                 AND m.user_id = p_user_id))))))))
$$;

CREATE OR REPLACE FUNCTION exercise_readable_by(p_exercise_id uuid, p_viewer_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
                        JOIN access_holdings h ON h.user_id = p_viewer_id AND access_role_has(h.role_key, 'module.list')
               WHERE e.id = p_exercise_id
                 AND (h.event_id IS NULL
                   OR (e.scope = 1 AND h.event_id = e.owner_event_id)))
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

DROP FUNCTION exercise_usable_version(uuid, uuid, uuid);
DROP FUNCTION exercise_usable_directly(uuid, uuid, uuid);
DROP FUNCTION exercise_public_version(uuid, uuid);
DROP FUNCTION exercise_readable_directly(uuid, uuid);
DROP FUNCTION exercise_wide_version(uuid);
DROP FUNCTION access_chooses_modules(uuid);
DROP FUNCTION exercise_version_number(uuid);

UPDATE exercise_proposals SET status = 2 WHERE status IN (3, 4);
ALTER TABLE exercise_proposals
    DROP COLUMN base_version_id,
    DROP COLUMN version_id,
    DROP COLUMN recipient_type,
    DROP CONSTRAINT exercise_proposals_status_check,
    ADD CONSTRAINT exercise_proposals_status_check CHECK (status IN (0, 1, 2));

DELETE FROM module_access_grants WHERE subject_type = 'all_events';
ALTER TABLE module_access_grants
    DROP CONSTRAINT module_access_grants_wide_role_check,
    DROP CONSTRAINT module_access_grants_wide_check,
    DROP COLUMN version_id,
    DROP CONSTRAINT module_access_grants_subject_type_check,
    ADD CONSTRAINT module_access_grants_subject_type_check CHECK (subject_type IN ('user', 'group'));
