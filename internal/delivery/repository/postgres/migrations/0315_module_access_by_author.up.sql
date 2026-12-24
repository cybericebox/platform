-- Access to a catalog module is given to people and groups by its author; events hold none. The author of a module is
-- its owner from the start. Who may use a module decides what an organiser may connect to an event.

-- Whoever creates a catalog module owns it.
CREATE FUNCTION exercise_author_owns() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF NEW.scope = 0 AND EXISTS (SELECT 1 FROM users u WHERE u.id = NEW.created_by AND u.deleted_at IS NULL) THEN
        INSERT INTO module_access_grants (exercise_id, subject_id, role_key, reason)
        VALUES (NEW.id, NEW.created_by, 'module_owner', 'author')
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER exercise_author_owns
    AFTER INSERT
    ON exercises
    FOR EACH ROW
EXECUTE FUNCTION exercise_author_owns();

-- The catalog modules there are: the one who created each owns it, when the account is alive.
WITH added AS (
    INSERT INTO module_access_grants (exercise_id, subject_id, role_key, reason)
        SELECT e.id, u.id, 'module_owner', 'migration 0315'
        FROM exercises e
                 JOIN users u ON u.id = e.created_by AND u.deleted_at IS NULL
        WHERE e.scope = 0
        ON CONFLICT DO NOTHING
        RETURNING exercise_id, subject_id, role_key)
INSERT
INTO access_grant_log (action, scope_type, module_id, subject_id, role_key, reason)
SELECT 'grant', 'module', exercise_id, subject_id, role_key, 'migration 0315'
FROM added;

-- What events had, their owners get: the modules opened to an event, the ones limited to their event of origin and the
-- ones an event already uses.
WITH had AS (SELECT a.exercise_id, a.event_id
             FROM exercise_event_access a
                      JOIN exercises e ON e.id = a.exercise_id AND e.scope = 0 AND e.access_level = 1
             UNION
             SELECT e.id, e.origin_event_id
             FROM exercises e
             WHERE e.scope = 0 AND e.access_level = 2 AND e.origin_event_id IS NOT NULL
             UNION
             SELECT ee.exercise_id, ee.event_id
             FROM event_exercises ee
                      JOIN exercises e ON e.id = ee.exercise_id AND e.scope = 0
             WHERE ee.status = 0 AND ee.detached_at IS NULL),
     added AS (
         INSERT INTO module_access_grants (exercise_id, subject_id, role_key, reason)
             SELECT DISTINCT had.exercise_id, g.subject_id, 'module_uses', 'migration 0315'
             FROM had
                      JOIN event_access_grants g
                           ON g.event_id = had.event_id AND g.subject_type = 'user' AND g.role_key = 'event_owner'
                      JOIN users u ON u.id = g.subject_id AND u.deleted_at IS NULL
             ON CONFLICT DO NOTHING
             RETURNING exercise_id, subject_id, role_key)
INSERT
INTO access_grant_log (action, scope_type, module_id, subject_id, role_key, reason)
SELECT 'grant', 'module', exercise_id, subject_id, role_key, 'migration 0315'
FROM added;

-- A module is added to an event by its author and by whoever was given access to it, and only the author gives that
-- access: the administrator and catalog roles neither use every module nor share any.
DELETE
FROM access_role_rights
WHERE role_key IN ('admin', 'catalog_manager')
  AND right_key IN ('module.access.grant', 'module.owner.replace', 'module.use');

UPDATE access_roles
SET description = 'Works with every module; adding one to an event and giving access are the author''s'
WHERE key = 'catalog_manager';

-- Access means the module may be added: reading and editing include using it.
INSERT INTO access_role_rights (role_key, right_key)
SELECT r.key, x.right_key
FROM access_roles r
         CROSS JOIN (VALUES ('module.open.participant'), ('module.use')) AS x(right_key)
WHERE r.key IN ('catalog_reader', 'catalog_editor')
ON CONFLICT DO NOTHING;

-- Whether a person may connect a module to an event: a module of the event itself, or a catalog module they were given
-- the use of (themself, through a group, or by a role on everything). A role held at an event gives no catalog module.
CREATE FUNCTION exercise_usable_by(p_exercise_id uuid, p_user_id uuid, p_event_id uuid)
    RETURNS boolean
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

-- Reading the catalog follows the roles on everything and on the module; a role at an event reads only the modules that
-- event owns.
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
