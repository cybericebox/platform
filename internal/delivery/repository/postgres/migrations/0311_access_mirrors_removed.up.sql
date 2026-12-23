-- The grant tables are the only record of who holds which role: the application reads and writes them. The triggers that
-- copied users.role and event_managers into them go; the column and the table stay, unread, until they are dropped.
-- Before that the two are compared: what the old place holds and the grants lack is added, and a difference that cannot
-- be read one way only stops the migration, so nobody gains or loses a role unnoticed. A deleted account holds nothing
-- and is left out.
DO
$$
DECLARE
    n       bigint;
    example text;
BEGIN
    -- A grant of one of the three account roles that the account column does not name.
    SELECT count(*), min(u.id::text)
    INTO n, example
    FROM users u
             JOIN access_grants g ON g.subject_type = 'user' AND g.subject_id = u.id
    WHERE u.deleted_at IS NULL
      AND g.role_key IN ('super_admin', 'admin', 'admin_viewer')
      AND g.role_key <> u.role;
    IF n > 0 THEN
        RAISE EXCEPTION 'migration 0311: % role grant(s) differ from users.role (account %, for example); make them agree and run the migration again', n, example;
    END IF;

    -- A personal staff grant of an event that event_managers does not have, or has as another role (a manager of role 0
    -- holds the owner grant, or the moderator grant when another one owns the event).
    SELECT count(*), min(g.event_id::text || ' / ' || g.subject_id::text)
    INTO n, example
    FROM event_access_grants g
             JOIN users u ON u.id = g.subject_id AND u.deleted_at IS NULL
             LEFT JOIN event_managers m ON m.event_id = g.event_id AND m.user_id = g.subject_id
    WHERE g.subject_type = 'user'
      AND g.role_key IN ('event_owner', 'event_moderator', 'event_observer')
      AND NOT coalesce(CASE g.role_key
                           WHEN 'event_owner' THEN m.role = 0
                           WHEN 'event_moderator' THEN m.role IN (0, 1)
                           ELSE m.role = 2 END, false);
    IF n > 0 THEN
        RAISE EXCEPTION 'migration 0311: % staff grant(s) differ from event_managers (event / account %, for example); make them agree and run the migration again', n, example;
    END IF;
END
$$;

WITH added AS (
    INSERT INTO access_grants (subject_id, role_key, reason)
        SELECT u.id, u.role, 'migration 0311'
        FROM users u
        WHERE u.deleted_at IS NULL
          AND u.role IN ('super_admin', 'admin', 'admin_viewer')
          AND NOT EXISTS (SELECT 1
                          FROM access_grants g
                          WHERE g.subject_type = 'user' AND g.subject_id = u.id AND g.role_key = u.role)
        RETURNING subject_id, role_key)
INSERT
INTO access_grant_log (action, scope_type, subject_id, role_key, reason)
SELECT 'grant', 'platform', subject_id, role_key, 'migration 0311'
FROM added;

-- The earliest manager of role 0 of an event without an owner grant takes it; every other missing row is a moderator or
-- an observer.
WITH missing AS (SELECT m.event_id,
                        m.user_id,
                        m.role,
                        row_number() OVER (PARTITION BY m.event_id, m.role ORDER BY m.created_at, m.user_id) AS n
                 FROM event_managers m
                          JOIN users u ON u.id = m.user_id AND u.deleted_at IS NULL
                 WHERE NOT EXISTS (SELECT 1
                                   FROM event_access_grants g
                                   WHERE g.event_id = m.event_id
                                     AND g.subject_type = 'user'
                                     AND g.subject_id = m.user_id
                                     AND g.role_key IN ('event_owner', 'event_moderator', 'event_observer'))),
     added AS (
         INSERT INTO event_access_grants (event_id, subject_id, role_key, reason)
             SELECT event_id,
                    user_id,
                    CASE
                        WHEN role = 0 AND n = 1 AND NOT EXISTS (SELECT 1
                                                                FROM event_access_grants o
                                                                WHERE o.event_id = missing.event_id
                                                                  AND o.role_key = 'event_owner') THEN 'event_owner'
                        WHEN role IN (0, 1) THEN 'event_moderator'
                        ELSE 'event_observer' END,
                    'migration 0311'
             FROM missing
             RETURNING event_id, subject_id, role_key)
INSERT
INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
SELECT 'grant', 'event', event_id, subject_id, role_key, 'migration 0311'
FROM added;

DROP TRIGGER users_access_sync ON users;
DROP FUNCTION access_sync_user_role();
DROP TRIGGER event_managers_access_sync ON event_managers;
DROP FUNCTION access_sync_event_manager();

-- The roles a person holds on everything, their own and through groups; {user} when none. The list of people shows,
-- filters and counts them.
CREATE FUNCTION access_user_roles(p_user uuid) RETURNS text[]
    LANGUAGE sql
    STABLE
AS
$$
SELECT coalesce(array_agg(DISTINCT g.role_key), '{user}')
FROM access_granted g
WHERE g.user_id = p_user
  AND g.event_id IS NULL
$$;

-- The one role shown where there is room for one: full access, the administrator, the observer, then any other.
CREATE FUNCTION access_user_role(p_user uuid) RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT r.role_key
FROM unnest(access_user_roles(p_user)) AS r(role_key)
ORDER BY array_position(ARRAY ['super_admin', 'admin', 'admin_viewer'], r.role_key), r.role_key
LIMIT 1
$$;

-- A moderator sees who holds rights on the event, as before; changing it stays with the manager and the owner.
INSERT INTO access_role_rights (role_key, right_key)
VALUES ('event_moderator', 'event.staff.view')
ON CONFLICT DO NOTHING;
UPDATE access_roles
SET description = 'Works in every section, sees the staff and does not change it'
WHERE key = 'event_moderator';
