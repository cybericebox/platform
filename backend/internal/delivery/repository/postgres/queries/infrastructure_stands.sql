-- name: ListPlatformRemovedStands :many
-- The teams whose labs are all destroyed: their stand is removed, whatever status is stored. This is the only place
-- the rule is written in SQL; the Go twin is AfterRemoval of the eventStand model. The queries below take the
-- answer as removed_ids.
SELECT event_team_id
FROM lab_bindings
GROUP BY event_team_id
HAVING bool_and(readiness = sqlc.arg(destroyed)::smallint);

-- name: ListPlatformStands :many
-- Stands of every event. An empty filter keeps everything; several values of one filter are alternatives. kinds:
-- 'event' for event teams or 'moderators' for the moderators team.
SELECT s.event_id, e.name AS event_name, e.tag AS event_tag, s.event_team_id, t.moderators,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name,
       s.status, COALESCE(s.reason, '')::text AS reason, s.updated_at, s.status_changed_at, s.generation,
       count(*) OVER ()::bigint AS total
FROM (SELECT event_id, event_team_id,
             (CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN sqlc.arg(removed_status)::smallint ELSE status END)::smallint AS status,
             CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN NULL ELSE reason END AS reason,
             updated_at, status_changed_at, generation
      FROM event_team_stands) s
JOIN events e ON e.id = s.event_id
JOIN event_teams t ON t.id = s.event_team_id
WHERE (coalesce(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR s.event_id = ANY (sqlc.arg(event_ids)::uuid[]))
  AND (sqlc.narg(statuses)::smallint[] IS NULL OR s.status = ANY(sqlc.narg(statuses)::smallint[]))
  AND (coalesce(cardinality(sqlc.arg(kinds)::text[]), 0) = 0 OR (CASE WHEN t.moderators THEN 'moderators' ELSE 'event' END) = ANY (sqlc.arg(kinds)::text[]))
  AND (sqlc.arg(search)::text = ''
    OR e.name ILIKE '%' || sqlc.arg(search)::text || '%'
    OR e.tag ILIKE '%' || sqlc.arg(search)::text || '%'
    OR event_team_public_name(t.individual, t.event_id, t.captain_id, t.name) ILIKE '%' || sqlc.arg(search)::text || '%')
ORDER BY
  CASE WHEN sqlc.arg(sort_by)::text = 'event' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(e.name) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'event' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(e.name) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'team' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'team' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'asc' THEN s.status END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'desc' THEN s.status END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'reason' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(COALESCE(s.reason, '')) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'reason' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(COALESCE(s.reason, '')) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'updatedAt' AND sqlc.arg(sort_dir)::text = 'asc' THEN s.updated_at END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'updatedAt' AND sqlc.arg(sort_dir)::text = 'desc' THEN s.updated_at END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'generation' AND sqlc.arg(sort_dir)::text = 'asc' THEN s.generation END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'generation' AND sqlc.arg(sort_dir)::text = 'desc' THEN s.generation END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'statusChangedAt' AND sqlc.arg(sort_dir)::text = 'asc' THEN s.status_changed_at END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'statusChangedAt' AND sqlc.arg(sort_dir)::text = 'desc' THEN s.status_changed_at END DESC,
  s.updated_at DESC, s.event_team_id
LIMIT sqlc.arg(limit_val) OFFSET sqlc.arg(offset_val);

-- name: ListPlatformStandEvents :many
SELECT e.id, e.name, e.tag
FROM events e
WHERE EXISTS (SELECT 1 FROM event_team_stands s WHERE s.event_id = e.id)
ORDER BY e.name, e.id;

-- name: CountPlatformStandsByStatus :many
SELECT s.status::smallint AS status, count(*)::bigint AS total
FROM (SELECT event_id, event_team_id,
             (CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN sqlc.arg(removed_status)::smallint ELSE status END)::smallint AS status,
             CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN NULL ELSE reason END AS reason,
             updated_at, status_changed_at, generation
      FROM event_team_stands) s
GROUP BY s.status;

-- name: CountPlatformStandsByKindStatus :many
-- The stand counts split by kind: moderators = the moderators team stand, else an event team stand.
SELECT t.moderators, s.status::smallint AS status, count(*)::bigint AS total
FROM (SELECT event_id, event_team_id,
             (CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN sqlc.arg(removed_status)::smallint ELSE status END)::smallint AS status,
             CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN NULL ELSE reason END AS reason,
             updated_at, status_changed_at, generation
      FROM event_team_stands) s
JOIN event_teams t ON t.id = s.event_team_id
GROUP BY t.moderators, s.status;

-- name: FacetPlatformStands :many
-- Counts of the stand table per value of one field (status, kind or event) under the other filters: the filter
-- of the field itself is ignored. The status key is the persisted smallint.
SELECT x.key::text AS key, count(*)::bigint AS count
FROM (SELECT CASE sqlc.arg(field)::text
                 WHEN 'status' THEN s.status::text
                 WHEN 'kind' THEN CASE WHEN t.moderators THEN 'moderators' ELSE 'event' END
                 WHEN 'event' THEN s.event_id::text
             END AS key
      FROM (SELECT event_id, event_team_id,
             (CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN sqlc.arg(removed_status)::smallint ELSE status END)::smallint AS status,
             CASE WHEN event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]) THEN NULL ELSE reason END AS reason,
             updated_at, status_changed_at, generation
      FROM event_team_stands) s
               JOIN events e ON e.id = s.event_id
               JOIN event_teams t ON t.id = s.event_team_id
      WHERE (sqlc.arg(field)::text = 'event' OR coalesce(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR s.event_id = ANY (sqlc.arg(event_ids)::uuid[]))
        AND (sqlc.arg(field)::text = 'status' OR sqlc.narg(statuses)::smallint[] IS NULL OR s.status = ANY(sqlc.narg(statuses)::smallint[]))
        AND (sqlc.arg(field)::text = 'kind' OR coalesce(cardinality(sqlc.arg(kinds)::text[]), 0) = 0 OR (CASE WHEN t.moderators THEN 'moderators' ELSE 'event' END) = ANY (sqlc.arg(kinds)::text[]))
        AND (sqlc.arg(search)::text = ''
          OR e.name ILIKE '%' || sqlc.arg(search)::text || '%'
          OR e.tag ILIKE '%' || sqlc.arg(search)::text || '%'
          OR event_team_public_name(t.individual, t.event_id, t.captain_id, t.name) ILIKE '%' || sqlc.arg(search)::text || '%')) x
WHERE x.key IS NOT NULL
GROUP BY x.key;
