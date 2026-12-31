-- name: ListAccessRoles :many
-- The roles of the platform (event_id is null) and, when an event is asked, those composed for it.
SELECT r.key, r.name, r.description, r.kind, r.event_id, r.builtin, r.system,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = r.key)::text[] AS rights
FROM access_roles r
WHERE r.event_id IS NULL OR r.event_id = sqlc.narg(event_id)::uuid
ORDER BY r.event_id NULLS FIRST, r.kind, lower(r.name), r.key;

-- name: GetAccessRole :one
-- One role with its rights, locked for the transaction.
SELECT r.key, r.name, r.description, r.kind, r.event_id, r.builtin, r.system,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = r.key)::text[] AS rights
FROM access_roles r
WHERE r.key = sqlc.arg(key)
    FOR UPDATE OF r;

-- name: InsertAccessRole :exec
INSERT INTO access_roles (key, name, description, kind, event_id, created_by)
VALUES (sqlc.arg(key), sqlc.arg(name), sqlc.arg(description), sqlc.arg(kind), sqlc.narg(event_id), sqlc.arg(created_by)::uuid);

-- name: UpdateAccessRole :exec
UPDATE access_roles
SET name = sqlc.arg(name), description = sqlc.arg(description), updated_at = now()
WHERE key = sqlc.arg(key);

-- name: DeleteAccessRole :exec
DELETE FROM access_roles WHERE key = sqlc.arg(key);

-- name: AddAccessRoleRights :exec
INSERT INTO access_role_rights (role_key, right_key)
SELECT sqlc.arg(role_key), unnest(sqlc.arg(right_keys)::text[])
ON CONFLICT DO NOTHING;

-- name: RemoveAccessRoleRights :exec
DELETE FROM access_role_rights WHERE role_key = sqlc.arg(role_key) AND right_key = ANY (sqlc.arg(right_keys)::text[]);

-- name: AccessRoleIsGranted :one
SELECT (EXISTS (SELECT 1 FROM access_grants WHERE access_grants.role_key = sqlc.arg(role_key))
    OR EXISTS (SELECT 1 FROM event_access_grants WHERE event_access_grants.role_key = sqlc.arg(role_key))
    OR EXISTS (SELECT 1 FROM module_access_grants WHERE module_access_grants.role_key = sqlc.arg(role_key))
    OR EXISTS (SELECT 1 FROM event_staff_invitations
               WHERE event_staff_invitations.role_key = sqlc.arg(role_key) AND closed_at IS NULL))::boolean AS granted;

-- name: AccessPersonHoldsRole :one
-- Whether the person holds the role anywhere, their own or through a group.
SELECT (EXISTS (SELECT 1 FROM access_holdings h WHERE h.user_id = sqlc.arg(user_id)::uuid AND h.role_key = sqlc.arg(role_key))
    OR EXISTS (SELECT 1
               FROM module_access_grants g
               WHERE g.role_key = sqlc.arg(role_key)
                 AND ((g.subject_type = 'user' AND g.subject_id = sqlc.arg(user_id)::uuid)
                   OR (g.subject_type = 'group' AND g.subject_id IN (SELECT m.group_id
                                                                     FROM access_group_members m
                                                                     WHERE m.user_id = sqlc.arg(user_id)::uuid)))))::boolean AS holds;

-- name: ListAccessGrantsOn :many
-- The grants made on everything (both ids null), on one event or on one module, with whom they name.
SELECT g.id, g.subject_type, g.subject_id, g.role_key, g.granted_by, g.granted_at, g.expires_at, g.reason,
       COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), ag.name, '')::text AS subject_name,
       COALESCE(u.email, '')::text AS subject_email,
       COALESCE(NULLIF(btrim(concat_ws(' ', gb.first_name, gb.last_name)), ''), gb.email, '')::text AS granted_by_name
FROM (SELECT id, NULL::uuid AS event_id, NULL::uuid AS module_id, subject_type, subject_id, role_key, granted_by,
             granted_at, expires_at, reason
      FROM access_grants
      UNION ALL
      SELECT id, event_id, NULL::uuid, subject_type, subject_id, role_key, granted_by, granted_at, expires_at, reason
      FROM event_access_grants
      UNION ALL
      SELECT id, NULL::uuid, exercise_id, subject_type, subject_id, role_key, granted_by, granted_at, expires_at, reason
      FROM module_access_grants
      WHERE subject_type <> 'all_events') g
         LEFT JOIN users u ON g.subject_type = 'user' AND u.id = g.subject_id
         LEFT JOIN access_groups ag ON g.subject_type = 'group' AND ag.id = g.subject_id
         LEFT JOIN users gb ON gb.id = g.granted_by
WHERE g.event_id IS NOT DISTINCT FROM sqlc.narg(event_id)::uuid
  AND g.module_id IS NOT DISTINCT FROM sqlc.narg(module_id)::uuid
ORDER BY g.granted_at, g.id
LIMIT 2000;

-- name: ListOwnAccessGrants :many
-- The grants made to the person themself.
SELECT g.id, g.event_id, g.module_id, g.role_key
FROM (SELECT id, NULL::uuid AS event_id, NULL::uuid AS module_id, subject_type, subject_id, role_key
      FROM access_grants
      UNION ALL
      SELECT id, event_id, NULL::uuid, subject_type, subject_id, role_key
      FROM event_access_grants
      UNION ALL
      SELECT id, NULL::uuid, exercise_id, subject_type, subject_id, role_key
      FROM module_access_grants) g
WHERE g.subject_type = 'user'
  AND g.subject_id = sqlc.arg(user_id)::uuid;

-- name: FindPlatformGrantEnd :one
-- The end of the grant of this role to this subject, if there is one (null: it has none).
SELECT expires_at
FROM access_grants
WHERE subject_type = sqlc.arg(subject_type) AND subject_id = sqlc.arg(subject_id) AND role_key = sqlc.arg(role_key);

-- name: FindEventGrantEnd :one
SELECT expires_at
FROM event_access_grants
WHERE event_id = sqlc.arg(event_id) AND subject_type = sqlc.arg(subject_type) AND subject_id = sqlc.arg(subject_id)
  AND role_key = sqlc.arg(role_key);

-- name: FindModuleGrantEnd :one
SELECT expires_at
FROM module_access_grants
WHERE exercise_id = sqlc.arg(module_id) AND subject_type = sqlc.arg(subject_type) AND subject_id = sqlc.arg(subject_id)
  AND role_key = sqlc.arg(role_key);

-- name: UpsertPlatformGrant :one
INSERT INTO access_grants (subject_type, subject_id, role_key, granted_by, expires_at, reason)
VALUES (sqlc.arg(subject_type), sqlc.arg(subject_id), sqlc.arg(role_key), sqlc.arg(granted_by)::uuid, sqlc.narg(expires_at), sqlc.arg(reason))
ON CONFLICT (subject_type, subject_id, role_key) DO UPDATE SET expires_at = EXCLUDED.expires_at, reason = EXCLUDED.reason,
                                                               granted_by = EXCLUDED.granted_by, granted_at = now()
RETURNING id;

-- name: UpsertEventGrant :one
INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key, granted_by, expires_at, reason)
VALUES (sqlc.arg(event_id), sqlc.arg(subject_type), sqlc.arg(subject_id), sqlc.arg(role_key), sqlc.arg(granted_by)::uuid,
        sqlc.narg(expires_at), sqlc.arg(reason))
ON CONFLICT (event_id, subject_type, subject_id, role_key) DO UPDATE SET expires_at = EXCLUDED.expires_at, reason = EXCLUDED.reason,
                                                                         granted_by = EXCLUDED.granted_by, granted_at = now()
RETURNING id;

-- name: UpsertModuleGrant :one
INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key, granted_by, expires_at, reason)
VALUES (sqlc.arg(module_id), sqlc.arg(subject_type), sqlc.arg(subject_id), sqlc.arg(role_key), sqlc.arg(granted_by)::uuid,
        sqlc.narg(expires_at), sqlc.arg(reason))
ON CONFLICT (exercise_id, subject_type, subject_id, role_key) DO UPDATE SET expires_at = EXCLUDED.expires_at, reason = EXCLUDED.reason,
                                                                            granted_by = EXCLUDED.granted_by, granted_at = now()
RETURNING id;

-- name: DeletePlatformGrant :exec
DELETE FROM access_grants WHERE id = sqlc.arg(id);

-- name: DeleteEventGrant :exec
DELETE FROM event_access_grants WHERE id = sqlc.arg(id);

-- name: DeleteModuleGrant :exec
DELETE FROM module_access_grants WHERE id = sqlc.arg(id);

-- name: AccessModuleExists :one
SELECT EXISTS (SELECT 1 FROM exercises WHERE id = sqlc.arg(id))::boolean;

-- name: LockFullAccess :exec
-- Serialises the changes that could take full access away from everybody.
SELECT pg_advisory_xact_lock(hashtextextended('access-full', 0));

-- name: PermanentFullAccessExists :one
-- Whether an active account holds full access with no end, its own or through a group.
SELECT EXISTS (SELECT 1
               FROM access_grants g
                        JOIN access_roles r ON r.key = g.role_key AND r.builtin
               WHERE g.expires_at IS NULL
                 AND ((g.subject_type = 'user' AND EXISTS (SELECT 1 FROM users u WHERE u.id = g.subject_id AND u.status = 'active' AND u.deleted_at IS NULL))
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                                     JOIN users u ON u.id = m.user_id AND u.status = 'active' AND u.deleted_at IS NULL
                                                            WHERE ag.id = g.subject_id AND ag.archived_at IS NULL))))::boolean AS held;

-- name: InsertAccessLog :exec
INSERT INTO access_grant_log (actor_id, action, scope_type, event_id, module_id, subject_type, subject_id, role_key, reason)
VALUES (sqlc.arg(actor_id)::uuid, sqlc.arg(action), sqlc.arg(scope_type), sqlc.narg(event_id), sqlc.narg(module_id), sqlc.arg(subject_type),
        sqlc.narg(subject_id), sqlc.arg(role_key), sqlc.arg(reason));

-- name: InsertAccessRoleLog :exec
-- A change of a role itself.
INSERT INTO access_grant_log (actor_id, action, scope_type, event_id, subject_type, role_key, role_name, added_rights, removed_rights)
VALUES (sqlc.arg(actor_id)::uuid, sqlc.arg(action), sqlc.arg(scope_type), sqlc.narg(event_id), 'user', sqlc.arg(role_key),
        sqlc.arg(role_name), sqlc.arg(added_rights)::text[], sqlc.arg(removed_rights)::text[]);

-- name: CountAccessRoleHolders :many
-- How many people, groups and objects hold each role: on one event, on one module, or anywhere with both ids null. With
-- live, grants that ran out are left out.
SELECT g.role_key,
       count(DISTINCT g.subject_id) FILTER (WHERE g.subject_type = 'user')::bigint  AS people,
       count(DISTINCT g.subject_id) FILTER (WHERE g.subject_type = 'group')::bigint AS groups,
       count(DISTINCT COALESCE(g.event_id, g.module_id))::bigint                    AS objects
FROM (SELECT NULL::uuid AS event_id, NULL::uuid AS module_id, subject_type, subject_id, role_key, expires_at
      FROM access_grants
      UNION ALL
      SELECT event_id, NULL::uuid, subject_type, subject_id, role_key, expires_at
      FROM event_access_grants
      UNION ALL
      SELECT NULL::uuid, exercise_id, subject_type, subject_id, role_key, expires_at
      FROM module_access_grants
      WHERE subject_type <> 'all_events') g
WHERE (sqlc.narg(event_id)::uuid IS NULL OR g.event_id = sqlc.narg(event_id)::uuid)
  AND (sqlc.narg(module_id)::uuid IS NULL OR g.module_id = sqlc.narg(module_id)::uuid)
  AND (NOT sqlc.arg(live)::boolean OR g.expires_at IS NULL OR g.expires_at > now())
GROUP BY g.role_key;

-- name: CountOpenRoleInvitations :one
SELECT count(*)::bigint
FROM event_staff_invitations
WHERE role_key = sqlc.arg(role_key)
  AND closed_at IS NULL;

-- name: RemoveAccountAccess :exec
-- Everything an account that is deleted holds goes with it: its roles on everything, on events and on modules, and its
-- group memberships, each with its line in the journal.
WITH platform AS (DELETE FROM access_grants WHERE subject_type = 'user' AND subject_id = sqlc.arg(user_id)::uuid RETURNING role_key),
     event AS (DELETE FROM event_access_grants WHERE subject_type = 'user' AND subject_id = sqlc.arg(user_id)::uuid RETURNING event_id, role_key),
     module AS (DELETE FROM module_access_grants WHERE subject_type = 'user' AND subject_id = sqlc.arg(user_id)::uuid RETURNING exercise_id, role_key),
     member AS (DELETE FROM access_group_members WHERE user_id = sqlc.arg(user_id)::uuid RETURNING group_id)
INSERT
INTO access_grant_log (actor_id, action, scope_type, event_id, module_id, subject_type, subject_id, group_id, role_key, reason)
SELECT sqlc.arg(actor_id)::uuid, 'revoke', 'platform', NULL::uuid, NULL::uuid, 'user', sqlc.arg(user_id)::uuid, NULL::uuid, role_key, 'account deleted'
FROM platform
UNION ALL
SELECT sqlc.arg(actor_id)::uuid, 'revoke', 'event', event_id, NULL, 'user', sqlc.arg(user_id)::uuid, NULL, role_key, 'account deleted'
FROM event
UNION ALL
SELECT sqlc.arg(actor_id)::uuid, 'revoke', 'module', NULL, exercise_id, 'user', sqlc.arg(user_id)::uuid, NULL, role_key, 'account deleted'
FROM module
UNION ALL
SELECT sqlc.arg(actor_id)::uuid, 'member.remove', 'platform', NULL, NULL, 'user', sqlc.arg(user_id)::uuid, group_id, '', 'account deleted'
FROM member;

-- name: IsModuleAuthor :one
-- Whether the person is the author of the module: the one who holds its ownership.
SELECT EXISTS (SELECT 1
               FROM module_access_grants
               WHERE exercise_id = sqlc.arg(module_id)::uuid
                 AND subject_type = 'user'
                 AND subject_id = sqlc.arg(user_id)::uuid
                 AND role_key = 'module_owner');

-- name: ModuleShare :one
-- Whether the person may give access to the module without being its author: «May give access» beside a live «Editor»,
-- held themself or through a group. endless: no end; otherwise until is the latest end of theirs.
SELECT (count(*) > 0)::boolean                             AS holds,
       COALESCE(bool_or(e.expires_at IS NULL), false)::boolean AS endless,
       COALESCE(max(e.expires_at), 'epoch')::timestamptz   AS until
FROM module_access_grants s
         JOIN module_access_grants e ON e.exercise_id = s.exercise_id AND e.subject_type = s.subject_type
    AND e.subject_id = s.subject_id AND e.role_key = 'catalog_editor'
WHERE s.exercise_id = sqlc.arg(module_id)::uuid
  AND s.role_key = 'module_share'
  AND (e.expires_at IS NULL OR e.expires_at > now())
  AND ((s.subject_type = 'user' AND s.subject_id = sqlc.arg(user_id)::uuid)
    OR (s.subject_type = 'group' AND s.subject_id IN (SELECT m.group_id
                                                     FROM access_group_members m
                                                              JOIN access_groups g ON g.id = m.group_id AND g.archived_at IS NULL
                                                     WHERE m.user_id = sqlc.arg(user_id)::uuid)));

-- name: ModuleAccessState :one
-- archived: the module is read only; authorless: no account in use is its author.
SELECT (x.archived_at IS NOT NULL)::boolean AS archived,
       (NOT EXISTS (SELECT 1
                    FROM module_access_grants g
                             JOIN users u ON u.id = g.subject_id AND u.status = 'active' AND u.deleted_at IS NULL
                    WHERE g.exercise_id = x.id AND g.subject_type = 'user' AND g.role_key = 'module_owner'))::boolean AS authorless
FROM exercises x
WHERE x.id = sqlc.arg(module_id)::uuid;

-- name: IsModuleWriter :one
-- Whether the person writes this module: its author, or whoever the module itself (or a group of theirs) gives the right
-- to change it. A role on all modules does not count.
SELECT EXISTS (SELECT 1
               FROM module_access_grants g
               WHERE g.exercise_id = sqlc.arg(module_id)::uuid
                 AND (g.expires_at IS NULL OR g.expires_at > now())
                 AND access_role_has(g.role_key, 'module.edit')
                 AND ((g.subject_type = 'user' AND g.subject_id = sqlc.arg(user_id)::uuid)
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                            WHERE ag.id = g.subject_id
                                                              AND ag.archived_at IS NULL
                                                              AND m.user_id = sqlc.arg(user_id)::uuid))));

-- name: CountModuleEventsBySubject :many
-- For each grant on a module: in how many events the module is connected by the person, or by a member of the group.
-- A number only: who gives access has no right to learn which events those are.
SELECT g.id, count(DISTINCT ee.event_id)::bigint AS events
FROM module_access_grants g
         JOIN event_exercises ee
              ON ee.exercise_id = g.exercise_id AND ee.status = 0 AND ee.detached_at IS NULL
                  AND ((g.subject_type = 'user' AND ee.created_by = g.subject_id)
                      OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                               FROM access_group_members m
                                                               WHERE m.group_id = g.subject_id
                                                                 AND m.user_id = ee.created_by)))
WHERE g.exercise_id = sqlc.arg(module_id)::uuid
GROUP BY g.id;
