-- name: CreateAccessGroup :one
INSERT INTO access_groups (name, description, created_by)
VALUES (sqlc.arg(name), sqlc.arg(description), sqlc.narg(created_by))
RETURNING id, name, description, created_by, created_at, updated_at, archived_at, 0::bigint AS member_count;

-- name: GetAccessGroup :one
SELECT g.id, g.name, g.description, g.created_by, g.created_at, g.updated_at, g.archived_at,
       (SELECT count(*) FROM access_group_members m WHERE m.group_id = g.id)::bigint AS member_count
FROM access_groups g
WHERE g.id = $1;

-- name: LockAccessGroup :one
-- Serialises the changes of one group (its members, its grants, its archiving).
SELECT id, archived_at
FROM access_groups
WHERE id = $1
FOR UPDATE;

-- name: ListAccessGroups :many
-- roles: the keys of the roles the group holds now, on everything, at an event or at a module.
SELECT g.id, g.name, g.description, g.created_by, g.created_at, g.updated_at, g.archived_at,
       (SELECT count(*) FROM access_group_members m WHERE m.group_id = g.id)::bigint AS member_count,
       ARRAY(SELECT DISTINCT held.role_key
             FROM (SELECT p.role_key FROM access_grants p
                   WHERE p.subject_type = 'group' AND p.subject_id = g.id AND (p.expires_at IS NULL OR p.expires_at > now())
                   UNION ALL
                   SELECT e.role_key FROM event_access_grants e
                   WHERE e.subject_type = 'group' AND e.subject_id = g.id AND (e.expires_at IS NULL OR e.expires_at > now())
                   UNION ALL
                   SELECT x.role_key FROM module_access_grants x
                   WHERE x.subject_type = 'group' AND x.subject_id = g.id AND (x.expires_at IS NULL OR x.expires_at > now())) held
             ORDER BY held.role_key)::text[] AS roles
FROM access_groups g
WHERE (sqlc.arg(include_archived)::boolean OR g.archived_at IS NULL)
  AND (coalesce(cardinality(sqlc.arg(member_ids)::uuid[]), 0) = 0
    OR EXISTS (SELECT 1 FROM access_group_members m WHERE m.group_id = g.id AND m.user_id = ANY (sqlc.arg(member_ids)::uuid[])))
ORDER BY lower(g.name), g.id
LIMIT 500;

-- name: UpdateAccessGroup :one
UPDATE access_groups
SET name = sqlc.arg(name), description = sqlc.arg(description), updated_at = now()
WHERE id = sqlc.arg(id)
  AND archived_at IS NULL
RETURNING id, name, description, created_by, created_at, updated_at, archived_at,
    (SELECT count(*) FROM access_group_members m WHERE m.group_id = access_groups.id)::bigint AS member_count;

-- name: ArchiveAccessGroup :execrows
UPDATE access_groups
SET archived_at = now(), updated_at = now()
WHERE id = $1
  AND archived_at IS NULL;

-- name: ListAccessGroupMembers :many
SELECT m.user_id, u.email, u.first_name, u.last_name, m.added_by, m.added_at
FROM access_group_members m
         JOIN users u ON u.id = m.user_id
WHERE m.group_id = $1
ORDER BY m.added_at, m.user_id
LIMIT 5000;

-- name: IsAccessGroupMember :one
SELECT EXISTS (SELECT 1 FROM access_group_members WHERE group_id = $1 AND user_id = $2)::boolean;

-- name: AddAccessGroupMember :execrows
INSERT INTO access_group_members (group_id, user_id, added_by)
VALUES (sqlc.arg(group_id), sqlc.arg(user_id), sqlc.narg(added_by))
ON CONFLICT DO NOTHING;

-- name: RemoveAccessGroupMember :execrows
DELETE
FROM access_group_members
WHERE group_id = $1
  AND user_id = $2;

-- name: ListAccessGroupGrants :many
-- Every grant of a group (platform, event and module), newest first, with the names of the role and of the object.
SELECT held.id, held.scope_type, held.event_id, held.module_id, held.role_key, held.granted_by, held.granted_at, held.expires_at, held.reason,
       COALESCE(r.name, '')::text AS role_name,
       COALESCE(NULLIF(ev.internal_name, ''), ev.name, x.name, '')::text AS object_name
FROM (SELECT id, 'platform'::text AS scope_type, NULL::uuid AS event_id, NULL::uuid AS module_id, subject_type, subject_id,
             role_key, granted_by, granted_at, expires_at, reason
      FROM access_grants
      UNION ALL
      SELECT id, 'event'::text, event_id, NULL::uuid, subject_type, subject_id, role_key, granted_by, granted_at, expires_at, reason
      FROM event_access_grants
      UNION ALL
      SELECT id, 'module'::text, NULL::uuid, exercise_id, subject_type, subject_id, role_key, granted_by, granted_at, expires_at, reason
      FROM module_access_grants) held
         LEFT JOIN access_roles r ON r.key = held.role_key
         LEFT JOIN events ev ON ev.id = held.event_id
         LEFT JOIN exercises x ON x.id = held.module_id
WHERE held.subject_type = 'group'
  AND held.subject_id = sqlc.arg(subject_id)::uuid
ORDER BY held.granted_at DESC, held.id;

-- name: ListLiveAccessGroupGrants :many
-- The grants of a group that reach its members now: platform (both ids NULL), event and module (with the event that
-- owns the module, if one does).
SELECT NULL::uuid AS event_id, NULL::uuid AS exercise_id, p.role_key
FROM access_grants p
WHERE p.subject_type = 'group'
  AND p.subject_id = $1
  AND (p.expires_at IS NULL OR p.expires_at > now())
UNION ALL
SELECT e.event_id, NULL::uuid, e.role_key
FROM event_access_grants e
WHERE e.subject_type = 'group'
  AND e.subject_id = $1
  AND (e.expires_at IS NULL OR e.expires_at > now())
UNION ALL
SELECT x.owner_event_id, m.exercise_id, m.role_key
FROM module_access_grants m
         JOIN exercises x ON x.id = m.exercise_id
WHERE m.subject_type = 'group'
  AND m.subject_id = $1
  AND (m.expires_at IS NULL OR m.expires_at > now());

-- name: ListGroupMemberParticipants :many
-- Members of a group who are approved participants of an event: staff cannot compete (spec §5.1).
SELECT p.user_id
FROM access_group_members m
         JOIN event_participants p ON p.user_id = m.user_id AND p.event_id = sqlc.arg(event_id)
WHERE m.group_id = sqlc.arg(group_id)
  AND p.status = 2
LIMIT 50;

-- name: IsApprovedParticipant :one
SELECT EXISTS (SELECT 1 FROM event_participants WHERE event_id = $1 AND user_id = $2 AND status = 2)::boolean;

-- name: ListGroupsOfUser :many
SELECT g.id, g.name
FROM access_group_members m
         JOIN access_groups g ON g.id = m.group_id
WHERE m.user_id = $1
  AND g.archived_at IS NULL
ORDER BY lower(g.name);

-- name: AccessEventExists :one
SELECT EXISTS (SELECT 1 FROM events WHERE id = $1)::boolean;

-- name: AccessActiveUser :one
-- The person, when they can hold access (no row: not found, blocked or deleted).
SELECT id FROM users WHERE id = $1 AND status = 'active' AND deleted_at IS NULL;

-- name: LockEventUserAccess :exec
-- Serialises, for one person at one event, the grant of staff access (to the person or through a group) and the
-- approval of the person as a participant: staff never take part (spec §5.1), and without the lock two transactions
-- that each see the other side absent could both commit (write skew). Held to the end of the transaction.
SELECT pg_advisory_xact_lock(hashtextextended(sqlc.arg(event_id)::uuid::text || ':' || sqlc.arg(user_id)::uuid::text, 0));

-- name: InsertAccessGroupLog :exec
INSERT INTO access_grant_log (actor_id, action, scope_type, event_id, subject_type, subject_id, group_id, role_key, reason)
VALUES (sqlc.narg(actor_id), sqlc.arg(action), sqlc.arg(scope_type), sqlc.narg(event_id), sqlc.arg(subject_type),
        sqlc.arg(subject_id), sqlc.narg(group_id), sqlc.arg(role_key), sqlc.arg(reason));

-- name: HasLiveEventAccessGrant :one
-- Whether a person holds any live staff grant at an event, their own or through a group that is not archived. An
-- event grant is staff by definition: staff run the event and do not compete in it.
SELECT (EXISTS (SELECT 1
                FROM event_access_grants g
                WHERE g.event_id = sqlc.arg(event_id)
                  AND g.subject_type = 'user'
                  AND g.subject_id = sqlc.arg(user_id)
                  AND (g.expires_at IS NULL OR g.expires_at > now()))
    OR EXISTS (SELECT 1
               FROM event_access_grants g
                        JOIN access_group_members m ON m.group_id = g.subject_id AND m.user_id = sqlc.arg(user_id)
                        JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
               WHERE g.event_id = sqlc.arg(event_id)
                 AND g.subject_type = 'group'
                 AND (g.expires_at IS NULL OR g.expires_at > now())))::boolean AS held;
