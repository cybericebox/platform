-- The log of the organiser's actions of an event (migration 0269, internal/useCase/event/journal.go). Append-only: rows are
-- written in the transaction of the change they record and never updated; they go with the event.

-- name: CreateEventJournalEntry :exec
INSERT INTO event_journal (id, event_id, at, actor_id, action, object_type, object_id, object_label, before, after, reason)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(at), sqlc.narg(actor_id), sqlc.arg(action), sqlc.arg(object_type),
        sqlc.narg(object_id), sqlc.arg(object_label), sqlc.arg(before), sqlc.arg(after), sqlc.arg(reason));

-- name: ListEventJournal :many
-- Newest first, keyset by (at, id): after_id is the last row of the previous page. action matches the whole action or
-- its dotted prefix ("team" finds "team.hidden"); every filter is optional.
SELECT j.id,
       j.at,
       j.actor_id,
       concat_ws(' ', u.first_name, u.last_name)::text AS actor_name,
       j.action,
       j.object_type,
       j.object_id,
       j.object_label,
       j.before,
       j.after,
       j.reason
FROM event_journal j
         LEFT JOIN users u ON u.id = j.actor_id
WHERE j.event_id = sqlc.arg(event_id)
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR j.at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR j.at < sqlc.narg(to_at)::timestamptz)
  AND (sqlc.narg(action)::text IS NULL OR j.action = sqlc.narg(action)::text OR left(j.action, length(sqlc.narg(action)::text) + 1) = sqlc.narg(action)::text || '.')
  AND (sqlc.narg(object_type)::text IS NULL OR j.object_type = sqlc.narg(object_type)::text)
  AND (sqlc.narg(object_id)::uuid IS NULL OR j.object_id = sqlc.narg(object_id)::uuid)
  AND (sqlc.narg(actor_id)::uuid IS NULL OR j.actor_id = sqlc.narg(actor_id)::uuid)
  AND (sqlc.narg(after_id)::uuid IS NULL
    OR (j.at, j.id) < (SELECT c.at, c.id FROM event_journal c WHERE c.id = sqlc.narg(after_id)::uuid AND c.event_id = sqlc.arg(event_id)))
ORDER BY j.at DESC, j.id DESC
LIMIT sqlc.arg(row_limit);
