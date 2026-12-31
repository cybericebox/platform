-- name: CountFairplayFindingsByEvents :many
-- How many findings each of the events has; an event without one has no row.
SELECT event_id, count(*)::bigint AS total
FROM fairplay_address_findings
WHERE event_id = ANY (sqlc.arg(event_ids)::uuid[])
GROUP BY event_id;
