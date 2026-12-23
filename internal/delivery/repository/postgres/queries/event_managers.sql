-- The staff of an event as the staff page knows it: the person's own grant of the owner (0), moderator (1) or observer (2)
-- role in event_access_grants. A grant that ran out is none.

-- name: CreateEventManager :one
WITH stored AS (
    INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at, reason)
        VALUES (sqlc.arg(event_id), sqlc.arg(user_id),
                CASE sqlc.arg(role)::smallint WHEN 0 THEN 'event_owner' WHEN 1 THEN 'event_moderator' ELSE 'event_observer' END,
                sqlc.arg(created_at), 'staff')
        RETURNING *),
     logged AS (INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
         SELECT 'grant', 'event', event_id, subject_id, role_key, reason FROM stored)
SELECT event_id, subject_id AS user_id, (CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END)::smallint AS role, granted_at AS created_at
FROM stored;

-- name: GetEventManager :one
SELECT event_id, subject_id AS user_id, (CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END)::smallint AS role, granted_at AS created_at
FROM event_access_grants
WHERE event_id = sqlc.arg(event_id)
  AND subject_type = 'user'
  AND subject_id = sqlc.arg(user_id)
  AND role_key IN ('event_owner', 'event_moderator', 'event_observer')
  AND (expires_at IS NULL OR expires_at > now())
ORDER BY role
LIMIT 1;

-- name: ListEventManagers :many
SELECT held.event_id, held.user_id, held.role, held.created_at
FROM (SELECT DISTINCT ON (subject_id) event_id, subject_id AS user_id, (CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END)::smallint AS role, granted_at AS created_at
      FROM event_access_grants
      WHERE event_id = sqlc.arg(event_id)
        AND subject_type = 'user'
        AND role_key IN ('event_owner', 'event_moderator', 'event_observer')
        AND (expires_at IS NULL OR expires_at > now())
      ORDER BY subject_id, role) held
ORDER BY held.role, held.created_at, held.user_id;

-- name: UpsertEventManager :one
-- Makes the person a moderator or an observer, one of the two. Nothing is stored (no row) for the owner of the event; role
-- 0 takes the owner grant when nobody else has it and is a moderator otherwise.
WITH wanted AS (
    SELECT CASE
               WHEN sqlc.arg(role)::smallint = 0 AND NOT EXISTS (SELECT 1
                                                                 FROM event_access_grants o
                                                                 WHERE o.event_id = sqlc.arg(event_id)
                                                                   AND o.role_key = 'event_owner') THEN 'event_owner'
               WHEN sqlc.arg(role)::smallint IN (0, 1) THEN 'event_moderator'
               ELSE 'event_observer' END AS role_key
    WHERE NOT EXISTS (SELECT 1
                      FROM event_access_grants o
                      WHERE o.event_id = sqlc.arg(event_id)
                        AND o.subject_type = 'user'
                        AND o.subject_id = sqlc.arg(user_id)
                        AND o.role_key = 'event_owner')),
     gone AS (DELETE FROM event_access_grants g USING wanted w
         WHERE g.event_id = sqlc.arg(event_id)
             AND g.subject_type = 'user'
             AND g.subject_id = sqlc.arg(user_id)
             AND g.role_key IN ('event_moderator', 'event_observer')
             AND g.role_key <> w.role_key
         RETURNING g.event_id, g.subject_id, g.role_key),
     stored AS (INSERT INTO event_access_grants (event_id, subject_id, role_key, granted_at, reason)
         SELECT sqlc.arg(event_id), sqlc.arg(user_id), w.role_key, sqlc.arg(created_at), 'staff'
         FROM wanted w
         ON CONFLICT (event_id, subject_type, subject_id, role_key) DO UPDATE
             SET expires_at = CASE WHEN event_access_grants.expires_at <= now() THEN NULL ELSE event_access_grants.expires_at END
         RETURNING event_id, subject_id, role_key, granted_at, (xmax = 0) AS inserted),
     logged AS (INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
         SELECT 'revoke', 'event', gone.event_id, gone.subject_id, gone.role_key, 'staff' FROM gone
         UNION ALL
         SELECT 'grant', 'event', stored.event_id, stored.subject_id, stored.role_key, 'staff' FROM stored WHERE inserted)
SELECT event_id, subject_id AS user_id, (CASE role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END)::smallint AS role, granted_at AS created_at
FROM stored;

-- name: DeleteNonOwnerEventManager :one
WITH gone AS (
    DELETE FROM event_access_grants
        WHERE event_access_grants.event_id = sqlc.arg(event_id)
            AND event_access_grants.subject_type = 'user'
            AND event_access_grants.subject_id = sqlc.arg(user_id)
            AND event_access_grants.role_key IN ('event_moderator', 'event_observer')
        RETURNING event_id, subject_id, role_key),
     logged AS (INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
         SELECT 'revoke', 'event', gone.event_id, gone.subject_id, gone.role_key, 'staff' FROM gone)
SELECT count(*)::bigint AS removed
FROM gone;
