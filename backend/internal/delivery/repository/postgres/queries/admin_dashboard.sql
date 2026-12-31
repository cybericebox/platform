-- The platform admin dashboard (docs/specs/ADMIN.md §3): every block is a handful of statements, never one per row.

-- name: DashboardFailedStands :many
-- Events with failed stands (events not finished or archived), the worst first, with the totals over all of them.
WITH failed AS (
    SELECT s.event_id, count(*)::bigint AS stands
    FROM event_team_stands s
    JOIN events e ON e.id = s.event_id
    WHERE s.status = 3
      AND NOT (s.event_team_id = ANY (sqlc.arg(removed_ids)::uuid[]))
      AND (e.archive_at IS NULL OR e.archive_at > sqlc.arg(now)::timestamptz)
      AND (e.manual_finished_at IS NULL OR e.manual_finished_at > sqlc.arg(now)::timestamptz)
      AND (e.finish_at IS NULL OR e.finish_at > sqlc.arg(now)::timestamptz)
    GROUP BY s.event_id
)
SELECT f.event_id, e.name::text AS event_name, f.stands,
       (SELECT sum(stands) FROM failed)::bigint AS total_stands,
       (SELECT count(*) FROM failed)::bigint    AS total_events
FROM failed f
JOIN events e ON e.id = f.event_id
ORDER BY f.stands DESC, e.name
LIMIT sqlc.arg(row_limit);

-- name: DashboardEventsWithoutReservation :many
-- Events that run stands, have not finished and start within the horizon (or run now), with no active reservation.
WITH due AS (
    SELECT e.id, e.name, e.start_at
    FROM events e
    WHERE e.infrastructure_allowed
      AND e.lifecycle_configured
      AND (e.archive_at IS NULL OR e.archive_at > sqlc.arg(now)::timestamptz)
      AND (e.manual_finished_at IS NULL OR e.manual_finished_at > sqlc.arg(now)::timestamptz)
      AND (e.finish_at IS NULL OR e.finish_at > sqlc.arg(now)::timestamptz)
      AND e.start_at < sqlc.arg(horizon)::timestamptz
      AND NOT EXISTS (SELECT 1 FROM resource_reservations r WHERE r.event_id = e.id AND r.kind = 'event' AND r.canceled_at IS NULL)
)
SELECT d.id AS event_id, d.name::text AS event_name, d.start_at, (SELECT count(*) FROM due)::bigint AS total_events
FROM due d
ORDER BY d.start_at, d.id
LIMIT sqlc.arg(row_limit);

-- name: DashboardPendingElevations :one
-- oldest_at is 'epoch' without a pending request.
SELECT count(*)::bigint AS total, COALESCE(min(requested_at), 'epoch'::timestamptz)::timestamptz AS oldest_at
FROM exercise_resource_elevations
WHERE status = 0;

-- name: DashboardWaitingProposals :one
-- Offers to all events that wait for a decision; oldest_at is 'epoch' without one.
SELECT count(*)::bigint AS total, COALESCE(min(p.proposed_at), 'epoch'::timestamptz)::timestamptz AS oldest_at
FROM exercise_proposals p
         JOIN exercises e ON e.id = p.exercise_id AND e.scope = 0 AND e.archived_at IS NULL
WHERE p.status = 0;

-- name: DashboardOpenErrors :many
SELECT g.id, g.title, g.occurrences, g.last_seen_at, (SELECT count(*) FROM error_groups WHERE status = 'open' AND kind NOT IN ('http_403', 'http_429'))::bigint AS total_groups
FROM error_groups g
WHERE g.status = 'open'
  AND g.kind NOT IN ('http_403', 'http_429')
ORDER BY g.last_seen_at DESC, g.id
LIMIT sqlc.arg(row_limit);

-- name: DashboardMailErrors :one
-- Deliveries that ended in an error since the given moment.
SELECT count(*)::bigint AS total
FROM notification_dispatch_targets t
WHERE t.status = 'error'
  AND t.updated_at >= sqlc.arg(since)::timestamptz;

-- name: DashboardCurrentEvents :many
-- Events that run now or start before the horizon, with their counters.
SELECT e.id, e.name::text AS name, e.tag, e.start_at, e.finish_at,
       (event_started(e.start_at, e.start_mode, e.started_at, sqlc.arg(now)::timestamptz))::boolean AS running,
       -- The lifecycle status as the events list derives it (finished events are not here), and whether the event is not
       -- available yet.
       (CASE
            WHEN e.withdraw_at IS NOT NULL AND e.withdraw_at <= sqlc.arg(now)::timestamptz THEN 4
            WHEN sqlc.arg(now)::timestamptz < e.publish_at OR e.publish_held_at IS NOT NULL THEN 0
            WHEN event_started(e.start_at, e.start_mode, e.started_at, sqlc.arg(now)::timestamptz) THEN 2
            ELSE 1
        END)::smallint AS lifecycle_status,
       (sqlc.arg(now)::timestamptz < e.available_from)::boolean AS pending,
       (SELECT count(*) FROM event_participants p WHERE p.event_id = e.id AND p.status = 2)::bigint AS participants,
       (SELECT count(*) FROM event_teams t WHERE t.event_id = e.id AND NOT t.moderators AND NOT t.hidden AND NOT t.individual)::bigint AS teams,
       (SELECT count(*) FROM event_team_stands s JOIN event_teams t ON t.id = s.event_team_id
        WHERE s.event_id = e.id AND NOT t.moderators AND s.status = 2)::bigint AS stands_ready,
       (SELECT count(*) FROM event_team_stands s JOIN event_teams t ON t.id = s.event_team_id
        WHERE s.event_id = e.id AND NOT t.moderators)::bigint AS stands_total
FROM events e
WHERE e.lifecycle_configured
  AND (e.archive_at IS NULL OR e.archive_at > sqlc.arg(now)::timestamptz)
  AND (e.manual_finished_at IS NULL OR e.manual_finished_at > sqlc.arg(now)::timestamptz)
  AND (e.finish_at IS NULL OR e.finish_at > sqlc.arg(now)::timestamptz)
  AND e.start_at < sqlc.arg(horizon)::timestamptz
ORDER BY e.start_at, e.id
LIMIT sqlc.arg(row_limit);
