-- What the access screens read: the roles of one person, the journal of the grants and the names of the objects.

-- name: ListAccessObjectNames :many
SELECT 'event'::text AS kind, e.id, COALESCE(NULLIF(e.internal_name, ''), e.name)::text AS name
FROM events e
WHERE e.id = ANY (sqlc.arg(event_ids)::uuid[])
UNION ALL
SELECT 'module'::text, x.id, x.name::text
FROM exercises x
WHERE x.id = ANY (sqlc.arg(module_ids)::uuid[]);

-- name: ListPersonAccessGrants :many
-- Every role in force a person holds, their own and through groups that are not archived, with what it is held on.
SELECT g.id, g.event_id, g.module_id, g.role_key, g.expires_at, g.granted_at,
       g.subject_type, g.subject_id,
       COALESCE(ag.name, '')::text AS group_name,
       COALESCE(r.name, '')::text AS role_name,
       COALESCE(NULLIF(e.internal_name, ''), e.name, x.name, '')::text AS object_name
FROM (SELECT id, NULL::uuid AS event_id, NULL::uuid AS module_id, subject_type, subject_id, role_key, expires_at, granted_at
      FROM access_grants
      UNION ALL
      SELECT id, event_id, NULL::uuid, subject_type, subject_id, role_key, expires_at, granted_at
      FROM event_access_grants
      UNION ALL
      SELECT id, NULL::uuid, exercise_id, subject_type, subject_id, role_key, expires_at, granted_at
      FROM module_access_grants) g
         LEFT JOIN access_groups ag ON g.subject_type = 'group' AND ag.id = g.subject_id
         LEFT JOIN access_roles r ON r.key = g.role_key
         LEFT JOIN events e ON e.id = g.event_id
         LEFT JOIN exercises x ON x.id = g.module_id
WHERE (g.expires_at IS NULL OR g.expires_at > now())
  AND ((g.subject_type = 'user' AND g.subject_id = sqlc.arg(user_id)::uuid)
    OR (g.subject_type = 'group' AND ag.archived_at IS NULL AND g.subject_id IN (SELECT m.group_id
                                                                                 FROM access_group_members m
                                                                                 WHERE m.user_id = sqlc.arg(user_id)::uuid)))
ORDER BY g.event_id NULLS FIRST, g.module_id NULLS FIRST, g.granted_at, g.id
LIMIT 2000;

-- name: ListAccessJournal :many
-- The changes of the grants, newest first; before_id is the last entry of the page before.
SELECT l.id, l.at, l.actor_id, l.action, l.scope_type, l.event_id, l.module_id, l.subject_type, l.subject_id, l.group_id,
       l.role_key, l.reason, l.added_rights, l.removed_rights,
       COALESCE(gr.name, sg.name, '')::text AS group_name,
       COALESCE(NULLIF(btrim(concat_ws(' ', a.first_name, a.last_name)), ''), a.email, '')::text AS actor_name,
       COALESCE(NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), u.email, sg.name, '')::text AS subject_name,
       COALESCE(NULLIF(l.role_name, ''), r.name, '')::text AS role_name,
       COALESCE(NULLIF(e.internal_name, ''), e.name, x.name, '')::text AS object_name,
       COALESCE(i.email, '')::text AS invited_email,
       ((l.event_id IS NOT NULL AND e.id IS NULL) OR (l.module_id IS NOT NULL AND x.id IS NULL))::boolean AS object_deleted
FROM access_grant_log l
         LEFT JOIN users a ON a.id = l.actor_id
         LEFT JOIN users u ON l.subject_type = 'user' AND u.id = l.subject_id
         LEFT JOIN access_groups sg ON l.subject_type = 'group' AND sg.id = l.subject_id
         LEFT JOIN access_groups gr ON gr.id = l.group_id
         LEFT JOIN access_roles r ON r.key = l.role_key
         LEFT JOIN events e ON e.id = l.event_id
         LEFT JOIN exercises x ON x.id = l.module_id
         LEFT JOIN event_staff_invitations i ON l.subject_type = 'invitation' AND i.id = l.subject_id
WHERE (coalesce(cardinality(sqlc.arg(role_keys)::text[]), 0) = 0 OR l.role_key = ANY (sqlc.arg(role_keys)::text[]))
  AND (sqlc.arg(before_id)::bigint = 0 OR l.id < sqlc.arg(before_id)::bigint)
  -- events and modules are one filter (the object of the change): a row of any of them
  AND ((coalesce(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(module_ids)::uuid[]), 0) = 0)
    OR l.event_id = ANY (sqlc.arg(event_ids)::uuid[]) OR l.module_id = ANY (sqlc.arg(module_ids)::uuid[]))
  AND (coalesce(cardinality(sqlc.arg(person_ids)::uuid[]), 0) = 0 OR (l.subject_type = 'user' AND l.subject_id = ANY (sqlc.arg(person_ids)::uuid[])))
ORDER BY l.id DESC
LIMIT sqlc.arg(limit_val);
