-- name: CreateAdminAuditLog :exec
INSERT INTO admin_audit_log (id, actor_id, permission, method, route, response_status, created_at, target, changes, ip,
                             target_names, target_kinds)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, sqlc.narg(ip), sqlc.arg(target_names), sqlc.arg(target_kinds));

-- name: ListAdminAuditLog :many
-- One page of the journal, newest first, keyset-paged by (created_at, id). Every filter is optional and takes several
-- values (any of them matches): statuses are exact codes and status_classes hundreds (4 = 4xx); target_ids are
-- "contains" matches (strpos, so no LIKE escaping) on the space-separated target; target_name is a case-insensitive
-- "contains" match on the stored names and on the current names of the people the entry refers to.
-- cursor_created_at/cursor_id continue after the last row of the previous page.
SELECT id, actor_id, permission, method, route, response_status, created_at, target, changes, ip, target_names,
       target_kinds
FROM admin_audit_log
WHERE (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
  AND (coalesce(cardinality(sqlc.arg(permissions)::text[]), 0) = 0 OR permission = ANY (sqlc.arg(permissions)::text[]))
  AND (coalesce(cardinality(sqlc.arg(routes)::text[]), 0) = 0 OR route = ANY (sqlc.arg(routes)::text[]))
  AND (coalesce(cardinality(sqlc.arg(methods)::text[]), 0) = 0 OR method = ANY (sqlc.arg(methods)::text[]))
  AND (coalesce(cardinality(sqlc.arg(statuses)::int[]), 0) + coalesce(cardinality(sqlc.arg(status_classes)::int[]), 0) = 0
       OR response_status = ANY (sqlc.arg(statuses)::int[])
       OR response_status / 100 = ANY (sqlc.arg(status_classes)::int[]))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR created_at <= sqlc.narg(to_at)::timestamptz)
  AND (coalesce(cardinality(sqlc.arg(target_kinds)::text[]), 0) = 0 OR target_kinds && sqlc.arg(target_kinds)::text[])
  AND (coalesce(cardinality(sqlc.arg(target_ids)::text[]), 0) = 0
       OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(target_ids)::text[]) AS w(id) WHERE strpos(target, w.id) > 0))
  AND (sqlc.narg(target_name)::text IS NULL
       OR EXISTS (SELECT 1
                  FROM jsonb_array_elements(admin_audit_log.target_names) AS n(item)
                  WHERE strpos(lower(n.item ->> 'Name'), lower(sqlc.narg(target_name)::text)) > 0)
       -- The people whose current name matches, found once per query.
       OR EXISTS (SELECT 1
                  FROM unnest(ARRAY(SELECT u.id::text
                                    FROM users u
                                    WHERE u.deleted_at IS NULL
                                      AND strpos(lower(concat_ws(' ', u.first_name, u.last_name)),
                                                 lower(sqlc.narg(target_name)::text)) > 0)) AS p(id)
                  WHERE strpos(admin_audit_log.target || admin_audit_log.target_names::text, p.id) > 0))
  AND (sqlc.narg(cursor_created_at)::timestamptz IS NULL
       OR (created_at, id) < (sqlc.narg(cursor_created_at)::timestamptz, sqlc.narg(cursor_id)::uuid))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(limit_val);

-- name: CountAdminAuditLog :one
-- How many journal rows the filters match (no cursor, no limit).
SELECT count(*)
FROM admin_audit_log
WHERE (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
  AND (coalesce(cardinality(sqlc.arg(permissions)::text[]), 0) = 0 OR permission = ANY (sqlc.arg(permissions)::text[]))
  AND (coalesce(cardinality(sqlc.arg(routes)::text[]), 0) = 0 OR route = ANY (sqlc.arg(routes)::text[]))
  AND (coalesce(cardinality(sqlc.arg(methods)::text[]), 0) = 0 OR method = ANY (sqlc.arg(methods)::text[]))
  AND (coalesce(cardinality(sqlc.arg(statuses)::int[]), 0) + coalesce(cardinality(sqlc.arg(status_classes)::int[]), 0) = 0
       OR response_status = ANY (sqlc.arg(statuses)::int[])
       OR response_status / 100 = ANY (sqlc.arg(status_classes)::int[]))
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR created_at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR created_at <= sqlc.narg(to_at)::timestamptz)
  AND (coalesce(cardinality(sqlc.arg(target_kinds)::text[]), 0) = 0 OR target_kinds && sqlc.arg(target_kinds)::text[])
  AND (coalesce(cardinality(sqlc.arg(target_ids)::text[]), 0) = 0
       OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(target_ids)::text[]) AS w(id) WHERE strpos(target, w.id) > 0))
  AND (sqlc.narg(target_name)::text IS NULL
       OR EXISTS (SELECT 1
                  FROM jsonb_array_elements(admin_audit_log.target_names) AS n(item)
                  WHERE strpos(lower(n.item ->> 'Name'), lower(sqlc.narg(target_name)::text)) > 0)
       -- The people whose current name matches, found once per query.
       OR EXISTS (SELECT 1
                  FROM unnest(ARRAY(SELECT u.id::text
                                    FROM users u
                                    WHERE u.deleted_at IS NULL
                                      AND strpos(lower(concat_ws(' ', u.first_name, u.last_name)),
                                                 lower(sqlc.narg(target_name)::text)) > 0)) AS p(id)
                  WHERE strpos(admin_audit_log.target || admin_audit_log.target_names::text, p.id) > 0));

-- name: CountAdminAuditLogFacet :many
-- How many entries have each value of a field under the other filters (the caller leaves the faceted field's own
-- filter empty). field: permission, route, method, status (a code and its class) or targetKind. Only the newest
-- scan_limit matching entries are counted, so the cost does not grow with the journal.
WITH matched AS (SELECT permission, route, method, response_status, target_kinds
                 FROM admin_audit_log
                 WHERE (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
                   AND (coalesce(cardinality(sqlc.arg(permissions)::text[]), 0) = 0 OR permission = ANY (sqlc.arg(permissions)::text[]))
                   AND (coalesce(cardinality(sqlc.arg(routes)::text[]), 0) = 0 OR route = ANY (sqlc.arg(routes)::text[]))
                   AND (coalesce(cardinality(sqlc.arg(methods)::text[]), 0) = 0 OR method = ANY (sqlc.arg(methods)::text[]))
                   AND (coalesce(cardinality(sqlc.arg(statuses)::int[]), 0) + coalesce(cardinality(sqlc.arg(status_classes)::int[]), 0) = 0
                        OR response_status = ANY (sqlc.arg(statuses)::int[])
                        OR response_status / 100 = ANY (sqlc.arg(status_classes)::int[]))
                   AND (sqlc.narg(from_at)::timestamptz IS NULL OR created_at >= sqlc.narg(from_at)::timestamptz)
                   AND (sqlc.narg(to_at)::timestamptz IS NULL OR created_at <= sqlc.narg(to_at)::timestamptz)
                   AND (coalesce(cardinality(sqlc.arg(target_kinds)::text[]), 0) = 0 OR target_kinds && sqlc.arg(target_kinds)::text[])
                   AND (coalesce(cardinality(sqlc.arg(target_ids)::text[]), 0) = 0
                        OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(target_ids)::text[]) AS w(id) WHERE strpos(target, w.id) > 0))
                   AND (sqlc.narg(target_name)::text IS NULL
                        OR EXISTS (SELECT 1
                                   FROM jsonb_array_elements(admin_audit_log.target_names) AS n(item)
                                   WHERE strpos(lower(n.item ->> 'Name'), lower(sqlc.narg(target_name)::text)) > 0)
                        -- The people whose current name matches, found once per query.
                        OR EXISTS (SELECT 1
                                   FROM unnest(ARRAY(SELECT u.id::text
                                                     FROM users u
                                                     WHERE u.deleted_at IS NULL
                                                       AND strpos(lower(concat_ws(' ', u.first_name, u.last_name)),
                                                                  lower(sqlc.narg(target_name)::text)) > 0)) AS p(id)
                                   WHERE strpos(admin_audit_log.target || admin_audit_log.target_names::text, p.id) > 0))
                 ORDER BY created_at DESC, id DESC
                 LIMIT sqlc.arg(scan_limit))
SELECT v.value::text AS value, count(*)::bigint AS total
FROM matched
CROSS JOIN LATERAL (SELECT unnest(CASE sqlc.arg(field)::text
    WHEN 'permission' THEN ARRAY[matched.permission]
    WHEN 'route' THEN ARRAY[matched.route]
    WHEN 'method' THEN ARRAY[matched.method]
    WHEN 'status' THEN ARRAY[(matched.response_status / 100)::text || 'xx', matched.response_status::text]
    WHEN 'targetKind' THEN matched.target_kinds
    ELSE ARRAY[]::text[] END) AS value) v
GROUP BY v.value
ORDER BY v.value;

-- name: ResolveAuditTargets :many
-- The objects behind the ids of a page of the journal (or of one new entry), in one query: ids are unique across the
-- tables, so every table is asked for all of them. ref is the id as the entry holds it, object_id the one to open.
-- person_id and person_name are the person an object stands for (a one-person team, the holder of a grant).
-- Never selects an address, a token or a login.
SELECT 'event'::text AS kind, id::text AS ref, id::text AS object_id, name::text AS name,
       '00000000-0000-0000-0000-000000000000'::uuid::uuid AS person_id, ''::text AS person_name, true::boolean AS present
FROM events
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'team', t.id::text, t.id::text, CASE WHEN t.individual THEN '' ELSE t.name END,
       CASE WHEN t.individual THEN t.captain_id ELSE '00000000-0000-0000-0000-000000000000'::uuid END,
       CASE WHEN t.individual THEN coalesce(btrim(concat_ws(' ', u.first_name, u.last_name)), '') ELSE '' END, true
FROM event_teams t
         LEFT JOIN users u ON u.id = t.captain_id AND u.deleted_at IS NULL
WHERE t.id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'user', id::text, id::text, btrim(concat_ws(' ', users.first_name, users.last_name)), '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM users
WHERE id = ANY (sqlc.arg(ids)::uuid[])
  AND deleted_at IS NULL
UNION ALL
SELECT 'agent', id::text, id::text, left(name, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', archived_at IS NULL
FROM infrastructure_agents
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'exercise', id::text, id::text, left(name, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM exercises
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'exercise', a.id::text, e.id::text, left(e.name, 200), '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM event_exercises a
         JOIN exercises e ON e.id = a.exercise_id
WHERE a.id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'challenge', id::text, id::text, left(coalesce(snapshot ->> 'name', ''), 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM event_challenges
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'test-lab', d.id::text, d.id::text, left(e.name, 200), '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM exercise_test_deployments d
         JOIN exercise_versions v ON v.id = d.version_id
         JOIN exercises e ON e.id = v.exercise_id
WHERE d.id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'role', key, key, name, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM access_roles
WHERE key = ANY (sqlc.arg(role_keys)::text[])
UNION ALL
SELECT 'group', id::text, id::text, left(name, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', archived_at IS NULL
FROM access_groups
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'grant', g.id::text, g.id::text, concat_ws(' — ', r.name, ag.name),
       CASE WHEN g.subject_type = 'user' THEN g.subject_id ELSE '00000000-0000-0000-0000-000000000000'::uuid END,
       coalesce(btrim(concat_ws(' ', u.first_name, u.last_name)), ''), true
FROM (SELECT id, subject_type, subject_id, role_key FROM access_grants
      UNION ALL
      SELECT id, subject_type, subject_id, role_key FROM event_access_grants
      UNION ALL
      SELECT id, subject_type, subject_id, role_key FROM module_access_grants) g
         JOIN access_roles r ON r.key = g.role_key
         LEFT JOIN access_groups ag ON g.subject_type = 'group' AND ag.id = g.subject_id
         LEFT JOIN users u ON g.subject_type = 'user' AND u.id = g.subject_id AND u.deleted_at IS NULL
WHERE g.id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'grant', i.id::text, i.id::text, r.name, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM event_staff_invitations i
         JOIN access_roles r ON r.key = i.role_key
WHERE i.id = ANY (sqlc.arg(ids)::uuid[])
  AND i.closed_at IS NULL
UNION ALL
SELECT 'email-template', id::text, id::text, left(coalesce(nullif(subject, ''), notification_type), 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM notification_email_templates
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'inapp-template', id::text, id::text, left(coalesce(nullif(title, ''), notification_type), 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM notification_in_app_templates
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'saved-template', id::text, id::text, left(name, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM notification_broadcast_templates
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'block-preset', id::text, id::text, left(name, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM notification_email_block_presets
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'banner', id::text, id::text, left(text, 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM site_banners
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'broadcast', id::text, id::text, left(coalesce(nullif(subject, ''), inapp_title), 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM notification_broadcasts
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'mail-provider', id::text, id::text, left(coalesce(nullif(name, ''), host), 200)::text, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM mail_smtp_configs
WHERE id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'reservation', s.id::text, s.id::text, coalesce(e.name, ''), '00000000-0000-0000-0000-000000000000'::uuid, '', s.canceled_at IS NULL
FROM resource_reservations s
         LEFT JOIN events e ON e.id = s.event_id
WHERE s.id = ANY (sqlc.arg(ids)::uuid[])
UNION ALL
SELECT 'change-request', c.id::text, c.id::text, e.name, '00000000-0000-0000-0000-000000000000'::uuid, '', true
FROM resource_change_requests c
         JOIN events e ON e.id = c.event_id
WHERE c.id = ANY (sqlc.arg(ids)::uuid[]);
