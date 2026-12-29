-- name: ListEventLiveScreens :many
-- The event's screens in the editor order; the first one is "Screen 1" of the
-- old single-screen routes.
SELECT *
FROM event_live_screens
WHERE event_id = sqlc.arg(event_id)
ORDER BY position, id;

-- name: GetEventLiveScreen :one
SELECT *
FROM event_live_screens
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: GetFirstEventLiveScreen :one
-- The standard results screen is never the first one of the single-screen routes.
SELECT *
FROM event_live_screens
WHERE event_id = sqlc.arg(event_id)
ORDER BY standard, position, id
LIMIT 1;

-- name: LockEventForLiveScreenChange :one
-- Serializes adding and deleting screens of one event (the limit and the
-- last screen are checked under it).
SELECT id
FROM events
WHERE id = sqlc.arg(id)
FOR UPDATE;

-- name: GetShownEventLiveScreen :one
-- The screen participants see.
SELECT *
FROM event_live_screens
WHERE event_id = sqlc.arg(event_id)
  AND shown_to_participants;

-- name: HideShownEventLiveScreen :exec
UPDATE event_live_screens
SET shown_to_participants = false,
    updated_at            = sqlc.arg(updated_at)
WHERE event_id = sqlc.arg(event_id)
  AND shown_to_participants;

-- name: ShowEventLiveScreen :execrows
UPDATE event_live_screens
SET shown_to_participants = true,
    updated_at            = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND published;

-- name: DeleteCopyTargetLiveScreens :exec
-- A copy takes the screens of its source instead of the ones it was created with.
DELETE
FROM event_live_screens
WHERE event_id = sqlc.arg(event_id);

-- name: CopyEventLiveScreen :exec
-- The screen as it is, under a new id; its links are not copied. Its uploaded images follow the new event, which holds
-- its own reference to the same files.
INSERT INTO event_live_screens (id, event_id, position, name, layout, layout_draft, format, standard, published,
                                shown_to_participants, created_at, updated_at)
SELECT sqlc.arg(new_id), sqlc.arg(new_event_id), src.position, src.name,
       replace(src.layout::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/')::jsonb,
       replace(src.layout_draft::text, '/api/events/' || src.event_id::text || '/', '/api/events/' || sqlc.arg(new_event_id)::uuid::text || '/')::jsonb,
       src.format,
       src.standard, src.published, src.shown_to_participants, sqlc.arg(now), sqlc.arg(now)
FROM event_live_screens AS src
WHERE src.id = sqlc.arg(source_id)
  AND src.event_id = sqlc.arg(source_event_id);

-- name: RepointCopiedPageScreen :exec
-- The results blocks of the copied pages show the copy of the screen they showed.
UPDATE event_pages
SET document = replace(document::text, sqlc.arg(old_id)::text, sqlc.arg(new_id)::text)::jsonb,
    draft    = replace(draft::text, sqlc.arg(old_id)::text, sqlc.arg(new_id)::text)::jsonb
WHERE event_id = sqlc.arg(event_id);

-- name: CreateEventLiveScreen :one
-- A new screen goes last.
INSERT INTO event_live_screens (id, event_id, position, name, layout, layout_draft, format, created_at, updated_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id),
        (SELECT coalesce(max(s.position) + 1, 0) FROM event_live_screens AS s WHERE s.event_id = sqlc.arg(event_id)),
        sqlc.arg(name), sqlc.arg(layout), sqlc.narg(layout_draft), sqlc.arg(format), sqlc.arg(created_at), sqlc.arg(created_at))
RETURNING *;

-- name: RenameEventLiveScreen :one
UPDATE event_live_screens
SET name       = sqlc.arg(name),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
RETURNING *;

-- name: SetEventLiveScreenPosition :execrows
UPDATE event_live_screens
SET position = sqlc.arg(position)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: SaveEventLiveScreenDraft :execrows
UPDATE event_live_screens
SET layout_draft = sqlc.arg(layout_draft),
    updated_at   = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: PublishEventLiveScreen :one
-- The draft becomes the published layout with the next version, which the
-- open screens poll for.
UPDATE event_live_screens
SET layout       = jsonb_set(layout_draft, '{version}', to_jsonb(((layout ->> 'version')::bigint + 1))),
    layout_draft = NULL,
    published    = true,
    updated_at   = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND layout_draft IS NOT NULL
RETURNING layout;

-- name: DeleteEventLiveScreen :execrows
-- Its links go with it (ON DELETE CASCADE), so its URL stops working.
DELETE
FROM event_live_screens
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);
