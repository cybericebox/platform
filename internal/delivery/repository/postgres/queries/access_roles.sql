-- name: ListUserRoleGrants :many
-- Every role a person holds, their own and through groups (an archived group gives nothing), on all objects
-- (event_id is null) and on single events, with what each role holds. Expired ones are included: the checker drops
-- them by the clock.
SELECT held.event_id,
       held.role_key,
       held.expires_at,
       role.builtin,
       ARRAY(SELECT rr.right_key FROM access_role_rights rr WHERE rr.role_key = role.key)::text[] AS rights
FROM (SELECT NULL::uuid AS event_id, u.role_key, u.expires_at
      FROM access_grants u
      WHERE u.subject_type = 'user'
        AND u.subject_id = sqlc.arg(user_id)
      UNION ALL
      SELECT NULL::uuid, g.role_key, g.expires_at
      FROM access_grants g
               JOIN access_group_members m ON m.group_id = g.subject_id AND m.user_id = sqlc.arg(user_id)
               JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
      WHERE g.subject_type = 'group'
      UNION ALL
      SELECT u.event_id, u.role_key, u.expires_at
      FROM event_access_grants u
      WHERE u.subject_type = 'user'
        AND u.subject_id = sqlc.arg(user_id)
      UNION ALL
      SELECT g.event_id, g.role_key, g.expires_at
      FROM event_access_grants g
               JOIN access_group_members m ON m.group_id = g.subject_id AND m.user_id = sqlc.arg(user_id)
               JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
      WHERE g.subject_type = 'group') held
         JOIN access_roles role ON role.key = held.role_key;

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
