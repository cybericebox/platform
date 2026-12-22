-- name: GetEventPageGate :one
SELECT page_id, event_id, blocks, version, updated_by, updated_at
FROM event_page_gates
WHERE page_id = sqlc.arg(page_id)
  AND event_id = sqlc.arg(event_id);

-- name: ListEventPageGates :many
SELECT page_id, event_id, blocks, version, updated_by, updated_at
FROM event_page_gates
WHERE event_id = sqlc.arg(event_id);

-- name: UpsertEventPageGate :one
-- The version moves only when the organiser asks everybody to confirm again.
INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_by, updated_at)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(blocks), 1, sqlc.narg(updated_by), sqlc.arg(updated_at))
ON CONFLICT (page_id) DO UPDATE
    SET blocks     = excluded.blocks,
        version    = event_page_gates.version + CASE WHEN sqlc.arg(reconfirm)::boolean THEN 1 ELSE 0 END,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at
RETURNING page_id, event_id, blocks, version, updated_by, updated_at;

-- name: ListUnconfirmedEventPageGates :many
-- The published pages that block something the person has not confirmed (and nobody waived) at the current version.
SELECT page.id AS page_id, page.slug, page.title, gate.blocks, gate.version
FROM event_page_gates gate
         JOIN event_pages page ON page.id = gate.page_id
         LEFT JOIN event_page_confirmations confirmation
                   ON confirmation.page_id = gate.page_id AND confirmation.user_id = sqlc.arg(user_id)
WHERE gate.event_id = sqlc.arg(event_id)
  AND page.published_at IS NOT NULL
  AND jsonb_array_length(gate.blocks) > 0
  AND COALESCE(confirmation.confirmed_version, 0) < gate.version
  AND COALESCE(confirmation.waived_version, 0) < gate.version
ORDER BY page.navigation_order, page.id;

-- name: ConfirmEventPage :one
-- A person confirms the current version of a page for themself; a repeat keeps the first time of that version.
INSERT INTO event_page_confirmations (page_id, event_id, user_id, confirmed_version, confirmed_at)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(version), sqlc.arg(at))
ON CONFLICT (page_id, user_id) DO UPDATE
    SET confirmed_version = excluded.confirmed_version,
        confirmed_at      = CASE
                                WHEN event_page_confirmations.confirmed_version = excluded.confirmed_version
                                    THEN event_page_confirmations.confirmed_at
                                ELSE excluded.confirmed_at END
RETURNING page_id, event_id, user_id, confirmed_version, confirmed_at, waived_version, waived_by, waived_at, waive_reason;

-- name: WaiveEventPage :one
-- An organiser waives the page for one person at the current version: who, when and why stay.
INSERT INTO event_page_confirmations (page_id, event_id, user_id, waived_version, waived_by, waived_at, waive_reason)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(version), sqlc.arg(waived_by), sqlc.arg(at),
        sqlc.arg(reason))
ON CONFLICT (page_id, user_id) DO UPDATE
    SET waived_version = excluded.waived_version,
        waived_by      = excluded.waived_by,
        waived_at      = excluded.waived_at,
        waive_reason   = excluded.waive_reason
RETURNING page_id, event_id, user_id, confirmed_version, confirmed_at, waived_version, waived_by, waived_at, waive_reason;

-- name: CountEventPageConfirmations :one
-- How many people confirmed or were waived at the current version of the page (for the organiser's list).
SELECT count(*) FILTER (WHERE confirmation.confirmed_version >= gate.version)::bigint AS confirmed,
       count(*) FILTER (WHERE COALESCE(confirmation.confirmed_version, 0) < gate.version
           AND confirmation.waived_version >= gate.version)::bigint                    AS waived
FROM event_page_gates gate
         JOIN event_page_confirmations confirmation ON confirmation.page_id = gate.page_id
WHERE gate.page_id = sqlc.arg(page_id)
  AND gate.event_id = sqlc.arg(event_id);
