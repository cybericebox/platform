-- The log of the organiser's actions of an event (migration 0269, internal/useCase/event/journal.go). Append-only: rows are
-- written in the transaction of the change they record and never updated; they go with the event.

-- name: CreateEventJournalEntry :exec
INSERT INTO event_journal (id, event_id, at, actor_id, action, object_type, object_id, object_label, before, after, reason)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(at), sqlc.narg(actor_id), sqlc.arg(action), sqlc.arg(object_type),
        sqlc.narg(object_id), sqlc.arg(object_label), sqlc.arg(before), sqlc.arg(after), sqlc.arg(reason));

-- name: ListEventJournal :many
-- Newest first. Two ways to page over the stable order (at, id): keyset (after_id is the last row of the previous page,
-- row_offset 0) or numbered pages (row_offset, no after_id). Every filter is optional; actions and
-- actor_ids take several values (any of them matches), an action matches the whole action or its dotted prefix
-- ("team" finds "team.hidden"). search is a case-insensitive "contains" (strpos, so no LIKE escaping) on what the row
-- shows: the actor's name, the label, the reason, the values of the facts and, through named_ids, the current names of
-- the objects the entry refers to (SearchEventJournalNames).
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
  AND (coalesce(cardinality(sqlc.arg(actions)::text[]), 0) = 0
    OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(actions)::text[]) AS a(code) WHERE j.action = a.code OR starts_with(j.action, a.code || '.')))
  AND (sqlc.narg(object_type)::text IS NULL OR j.object_type = sqlc.narg(object_type)::text)
  AND (sqlc.narg(object_id)::uuid IS NULL OR j.object_id = sqlc.narg(object_id)::uuid)
  AND (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR j.actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
  AND (sqlc.narg(search)::text IS NULL
    OR strpos(lower(concat_ws(' ', u.first_name, u.last_name)), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.object_label), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.reason), lower(sqlc.narg(search)::text)) > 0
    OR j.object_id = ANY (sqlc.arg(named_ids)::uuid[])
    OR EXISTS (SELECT 1
               FROM (SELECT b.value FROM jsonb_each_text(j.before) AS b UNION ALL SELECT n.value FROM jsonb_each_text(j.after) AS n) AS fact
               WHERE strpos(lower(fact.value), lower(sqlc.narg(search)::text)) > 0
                  OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(named_ids)::uuid[]) AS m(id) WHERE strpos(fact.value, m.id::text) > 0)))
  AND (sqlc.narg(after_id)::uuid IS NULL
    OR (j.at, j.id) < (SELECT c.at, c.id FROM event_journal c WHERE c.id = sqlc.narg(after_id)::uuid AND c.event_id = sqlc.arg(event_id)))
ORDER BY j.at DESC, j.id DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: ListEventJournalOldestFirst :many
-- The same read, oldest first (the index is read backwards).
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
  AND (coalesce(cardinality(sqlc.arg(actions)::text[]), 0) = 0
    OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(actions)::text[]) AS a(code) WHERE j.action = a.code OR starts_with(j.action, a.code || '.')))
  AND (sqlc.narg(object_type)::text IS NULL OR j.object_type = sqlc.narg(object_type)::text)
  AND (sqlc.narg(object_id)::uuid IS NULL OR j.object_id = sqlc.narg(object_id)::uuid)
  AND (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR j.actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
  AND (sqlc.narg(search)::text IS NULL
    OR strpos(lower(concat_ws(' ', u.first_name, u.last_name)), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.object_label), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.reason), lower(sqlc.narg(search)::text)) > 0
    OR j.object_id = ANY (sqlc.arg(named_ids)::uuid[])
    OR EXISTS (SELECT 1
               FROM (SELECT b.value FROM jsonb_each_text(j.before) AS b UNION ALL SELECT n.value FROM jsonb_each_text(j.after) AS n) AS fact
               WHERE strpos(lower(fact.value), lower(sqlc.narg(search)::text)) > 0
                  OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(named_ids)::uuid[]) AS m(id) WHERE strpos(fact.value, m.id::text) > 0)))
  AND (sqlc.narg(after_id)::uuid IS NULL
    OR (j.at, j.id) > (SELECT c.at, c.id FROM event_journal c WHERE c.id = sqlc.narg(after_id)::uuid AND c.event_id = sqlc.arg(event_id)))
ORDER BY j.at ASC, j.id ASC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountEventJournal :one
-- How many entries the filters of ListEventJournal match (no cursor, no limit).
SELECT count(*)
FROM event_journal j
         LEFT JOIN users u ON u.id = j.actor_id
WHERE j.event_id = sqlc.arg(event_id)
  AND (sqlc.narg(from_at)::timestamptz IS NULL OR j.at >= sqlc.narg(from_at)::timestamptz)
  AND (sqlc.narg(to_at)::timestamptz IS NULL OR j.at < sqlc.narg(to_at)::timestamptz)
  AND (coalesce(cardinality(sqlc.arg(actions)::text[]), 0) = 0
    OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(actions)::text[]) AS a(code) WHERE j.action = a.code OR starts_with(j.action, a.code || '.')))
  AND (sqlc.narg(object_type)::text IS NULL OR j.object_type = sqlc.narg(object_type)::text)
  AND (sqlc.narg(object_id)::uuid IS NULL OR j.object_id = sqlc.narg(object_id)::uuid)
  AND (coalesce(cardinality(sqlc.arg(actor_ids)::uuid[]), 0) = 0 OR j.actor_id = ANY (sqlc.arg(actor_ids)::uuid[]))
  AND (sqlc.narg(search)::text IS NULL
    OR strpos(lower(concat_ws(' ', u.first_name, u.last_name)), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.object_label), lower(sqlc.narg(search)::text)) > 0
    OR strpos(lower(j.reason), lower(sqlc.narg(search)::text)) > 0
    OR j.object_id = ANY (sqlc.arg(named_ids)::uuid[])
    OR EXISTS (SELECT 1
               FROM (SELECT b.value FROM jsonb_each_text(j.before) AS b UNION ALL SELECT n.value FROM jsonb_each_text(j.after) AS n) AS fact
               WHERE strpos(lower(fact.value), lower(sqlc.narg(search)::text)) > 0
                  OR EXISTS (SELECT 1 FROM unnest(sqlc.arg(named_ids)::uuid[]) AS m(id) WHERE strpos(fact.value, m.id::text) > 0)));

-- name: ListEventJournalActors :many
-- The people who have acted in the event, each once, by name. The names are the ones the rows themselves show.
SELECT DISTINCT u.id::uuid AS id, concat_ws(' ', u.first_name, u.last_name)::text AS name
FROM event_journal j
         JOIN users u ON u.id = j.actor_id
WHERE j.event_id = sqlc.arg(event_id)
ORDER BY 2, 1;
