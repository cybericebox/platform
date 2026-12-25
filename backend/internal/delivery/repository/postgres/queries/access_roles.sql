-- name: GetAccessState :one
-- Whether what was loaded for a person is still theirs: the version of their roles and groups, whether the gate lets
-- the account in (as GetUserAccess and the sign-in: blocked and removed are refused) and whether its roles count (as
-- ListUserRoleGrants).
SELECT u.access_version,
       (u.status <> 'blocked' AND u.deleted_at IS NULL)::boolean AS admitted,
       (u.status = 'active' AND u.deleted_at IS NULL)::boolean AS active
FROM users u
WHERE u.id = sqlc.arg(user_id)::uuid;

-- name: ListUserRoleGrants :many
-- Every role a person holds, their own and through groups (an archived group gives nothing), on all objects (both
-- ids null), on single events and on single modules, with what each role holds. Expired ones are included: the checker
-- drops them by the clock. An account that is not in use (blocked, deleted, not set up yet) holds nothing, as in
-- access_holdings.
SELECT held.event_id,
       held.module_id,
       held.role_key,
       held.expires_at,
       role.builtin,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = role.key)::text[] AS rights
FROM (SELECT NULL::uuid AS event_id, NULL::uuid AS module_id, p.subject_type, p.subject_id, p.role_key, p.expires_at
      FROM access_grants p
      UNION ALL
      SELECT e.event_id, NULL::uuid, e.subject_type, e.subject_id, e.role_key, e.expires_at
      FROM event_access_grants e
      UNION ALL
      SELECT NULL::uuid, m.exercise_id, m.subject_type, m.subject_id, m.role_key, m.expires_at
      FROM module_access_grants m) held
         JOIN access_roles role ON role.key = held.role_key
WHERE EXISTS (SELECT 1
              FROM users u
              WHERE u.id = sqlc.arg(user_id)::uuid AND u.status = 'active' AND u.deleted_at IS NULL)
  AND ((held.subject_type = 'user' AND held.subject_id = sqlc.arg(user_id)::uuid)
    OR (held.subject_type = 'group' AND held.subject_id IN (SELECT gm.group_id
                                                            FROM access_group_members gm
                                                                     JOIN access_groups ag
                                                                          ON ag.id = gm.group_id AND ag.archived_at IS NULL
                                                            WHERE gm.user_id = sqlc.arg(user_id)::uuid)));

-- name: ListUserRoleGrantRecords :many
-- ListUserRoleGrants whatever the state of the account: what a person was given, for the rule of who may act on their
-- account. A blocked person keeps their grants.
SELECT held.event_id,
       held.module_id,
       held.role_key,
       held.expires_at,
       role.builtin,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = role.key)::text[] AS rights
FROM (SELECT NULL::uuid AS event_id, NULL::uuid AS module_id, p.subject_type, p.subject_id, p.role_key, p.expires_at
      FROM access_grants p
      UNION ALL
      SELECT e.event_id, NULL::uuid, e.subject_type, e.subject_id, e.role_key, e.expires_at
      FROM event_access_grants e
      UNION ALL
      SELECT NULL::uuid, m.exercise_id, m.subject_type, m.subject_id, m.role_key, m.expires_at
      FROM module_access_grants m) held
         JOIN access_roles role ON role.key = held.role_key
WHERE (held.subject_type = 'user' AND held.subject_id = sqlc.arg(user_id)::uuid)
   OR (held.subject_type = 'group' AND held.subject_id IN (SELECT gm.group_id
                                                           FROM access_group_members gm
                                                                    JOIN access_groups ag
                                                                         ON ag.id = gm.group_id AND ag.archived_at IS NULL
                                                           WHERE gm.user_id = sqlc.arg(user_id)::uuid));

-- name: ListReadyRoleRights :many
-- The roles that are not composed for one event, with what each holds.
SELECT role.key,
       role.name,
       role.description,
       role.kind,
       role.builtin,
       role.system,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = role.key)::text[] AS rights
FROM access_roles role
WHERE role.event_id IS NULL
ORDER BY role.key;

-- name: RightsModuleOwner :one
-- The event that owns a module; null for a catalog module.
SELECT owner_event_id
FROM exercises
WHERE id = sqlc.arg(module_id);
