-- name: CreateEventStage :one
INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, opens_with_event, closes_with_event, lab_retention_minutes,
                          kind, start_mode, countdown_seconds, keep_readable, rating_weight, created_at, updated_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(name), sqlc.arg(opens_at), sqlc.arg(closes_at), sqlc.arg(opens_with_event), sqlc.arg(closes_with_event), sqlc.narg(lab_retention_minutes),
 sqlc.arg(kind), sqlc.arg(start_mode), sqlc.arg(countdown_seconds), sqlc.arg(keep_readable), sqlc.arg(rating_weight), sqlc.arg(created_at), sqlc.arg(updated_at))
RETURNING *;

-- name: GetEventStage :one
SELECT *
FROM event_stages
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: ListEventStages :many
-- Order is time: stages never overlap.
SELECT *
FROM event_stages
WHERE event_id = sqlc.arg(event_id)
ORDER BY opens_at ASC, id ASC;

-- name: UpdateEventStage :one
UPDATE event_stages
SET lab_retention_minutes=sqlc.narg(lab_retention_minutes),name       = sqlc.arg(name),
    opens_at   = sqlc.arg(opens_at),
    closes_at  = sqlc.arg(closes_at),
    opens_with_event = sqlc.arg(opens_with_event),
    closes_with_event = sqlc.arg(closes_with_event),
    kind = sqlc.arg(kind),
    start_mode = sqlc.arg(start_mode),
    started_at = sqlc.narg(started_at),
    planned_opens_at = sqlc.narg(planned_opens_at),
    planned_closes_at = sqlc.narg(planned_closes_at),
    closed_early_from = sqlc.narg(closed_early_from),
    countdown_seconds = sqlc.arg(countdown_seconds),
    keep_readable = sqlc.arg(keep_readable),
    rating_weight = sqlc.arg(rating_weight),
    participants_mode = sqlc.arg(participants_mode),
    solves_visibility = sqlc.narg(solves_visibility),
    show_own_points = sqlc.narg(show_own_points),
    team_detail = sqlc.narg(team_detail),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  -- Taking the press back is a part of the statement: only while more than a second is left before T0 by the clock of
  -- the database, so a cancel and T0 cannot both happen.
  AND (NOT sqlc.arg(cancel)::boolean
       OR (started_at IS NOT NULL AND started_at > clock_timestamp() + interval '1 second'))
  -- The button of a part is written against what was read: the row must still be the one that was read (optimistic
  -- lock), a press needs the part still unpressed, an extension needs its end still ahead, all by the database.
  AND (sqlc.narg(expected_updated_at)::timestamptz IS NULL OR updated_at = sqlc.narg(expected_updated_at)::timestamptz)
  AND (NOT sqlc.arg(require_unpressed)::boolean OR started_at IS NULL)
  AND (NOT sqlc.arg(require_open)::boolean OR closes_at > clock_timestamp())
RETURNING *;

-- name: DeleteEventStage :execrows
DELETE FROM event_stages
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: CountEventStageSets :one
-- Every set that still points at the stage (detached ones too: the foreign key would refuse the delete).
SELECT count(*)::integer
FROM event_exercises
WHERE stage_id = sqlc.arg(stage_id);

-- name: SetEventExerciseStage :one
UPDATE event_exercises
SET stage_id = sqlc.narg(stage_id)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0
RETURNING *;

-- name: GetEventPartNamesShown :one
SELECT show_part_names_before_open
FROM event_configs
WHERE event_id = sqlc.arg(event_id);
