-- name: ListEventTaskFlags :many
-- Every task of the event's active sets with what decides whether it counts as hidden and whether it has hints.
SELECT ec.id,
       ec.event_exercise_id,
       ec.published,
       ec.hints_enabled,
       (COALESCE(jsonb_array_length(ec.hints), 0) > 0)::bool AS has_hints,
       ee.open_at,
       s.opens_at         AS part_opens_at,
       COALESCE(s.opens_with_event, false)::bool AS part_opens_with_event,
       COALESCE(s.start_mode, 0)::smallint       AS part_start_mode,
       s.started_at       AS part_started_at
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
LEFT JOIN event_stages s ON s.id = ee.stage_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
ORDER BY ee.created_at, ec.order_index, ec.id;

-- name: SetEventHintsEnabled :execrows
-- The one switch: every task of the active sets that has hints follows it. Costs and opened hints stay.
UPDATE event_challenges ec
SET hints_enabled = sqlc.arg(enabled)
FROM event_exercises ee
WHERE ee.id = ec.event_exercise_id
  AND ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
  AND COALESCE(jsonb_array_length(ec.hints), 0) > 0
  AND ec.hints_enabled IS DISTINCT FROM sqlc.arg(enabled);

-- name: GetEventHiddenTaskState :one
SELECT *
FROM event_hidden_task_states
WHERE event_id = sqlc.arg(event_id);

-- name: SetEventHiddenTasksIntended :exec
INSERT INTO event_hidden_task_states (event_id, intended_ids)
VALUES (sqlc.arg(event_id), sqlc.arg(intended_ids)::uuid[])
ON CONFLICT (event_id) DO UPDATE SET intended_ids = excluded.intended_ids;

-- name: MarkEventHiddenTasksNotice :execrows
-- Claims one of the three notices for this start; 0 rows: another pass already told it.
INSERT INTO event_hidden_task_states AS st (event_id, day_sent_for, hour_sent_for, start_sent_for)
VALUES (sqlc.arg(event_id), sqlc.narg(day_for), sqlc.narg(hour_for), sqlc.narg(start_for))
ON CONFLICT (event_id) DO UPDATE
    SET day_sent_for   = COALESCE(excluded.day_sent_for, st.day_sent_for),
        hour_sent_for  = COALESCE(excluded.hour_sent_for, st.hour_sent_for),
        start_sent_for = COALESCE(excluded.start_sent_for, st.start_sent_for)
WHERE (excluded.day_sent_for IS NOT NULL AND st.day_sent_for IS DISTINCT FROM excluded.day_sent_for)
   OR (excluded.hour_sent_for IS NOT NULL AND st.hour_sent_for IS DISTINCT FROM excluded.hour_sent_for)
   OR (excluded.start_sent_for IS NOT NULL AND st.start_sent_for IS DISTINCT FROM excluded.start_sent_for);

-- name: ListEventsNearStart :many
-- Events whose start is within a day ahead or an hour behind and which nobody finished by hand.
SELECT id
FROM events
WHERE lifecycle_configured
  AND manual_finished_at IS NULL
  AND finish_at > sqlc.arg(now)::timestamptz
  AND start_at > sqlc.arg(now)::timestamptz - INTERVAL '1 hour'
  AND start_at <= sqlc.arg(now)::timestamptz + INTERVAL '24 hours';
