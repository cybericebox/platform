-- name: CountEventTaskHints :one
-- The state of the one switch of hints: tasks of the active sets that have hints, and how many of them show them.
SELECT count(*)::integer AS with_hints,
       count(*) FILTER (WHERE ec.hints_enabled)::integer AS enabled
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
  AND COALESCE(jsonb_array_length(ec.hints), 0) > 0;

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

-- name: ListEventModuleShowing :many
-- Every active module of the event with what says whether participants see it: the setting, the moment it shows (NULL:
-- not known yet) and how many of its tasks are not hidden one by one.
SELECT ee.id,
       ee.open_mode,
       COALESCE(event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at), 'epoch')::timestamptz AS shown_at,
       (SELECT count(*) FROM event_challenges ec WHERE ec.event_exercise_id = ee.id AND ec.published)::integer AS tasks,
       ee.stage_id,
       ee.open_at,
       ee.open_after_seconds,
       ee.opened_at
FROM event_exercises ee
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
ORDER BY ee.sort_order, ee.created_at, ee.id;

-- name: SetEventExerciseShowing :execrows
-- The "show" setting of active modules, one or many at once. A press of the button stays while the mode stays
-- "by the button"; any other mode has none.
UPDATE event_exercises
SET open_mode           = sqlc.arg(open_mode),
    open_at             = sqlc.narg(open_at),
    open_after_seconds  = sqlc.narg(open_after_seconds),
    close_at            = sqlc.narg(close_at),
    close_after_seconds = sqlc.narg(close_after_seconds),
    -- A setting left out of the call stays.
    shown_before_open   = COALESCE(sqlc.narg(shown_before_open), shown_before_open),
    kept_after_close    = CASE WHEN sqlc.arg(set_kept)::boolean THEN sqlc.narg(kept_after_close) ELSE kept_after_close END,
    opened_at           = CASE WHEN sqlc.arg(open_mode)::smallint = 2 THEN opened_at END
WHERE event_id = sqlc.arg(event_id)
  AND status = 0
  AND id = ANY (sqlc.arg(ids)::uuid[]);

-- name: MarkEventModuleNotice :execrows
-- Claims one of the three notices for this opening of a part; 0 rows: another pass already told it.
INSERT INTO event_module_notice_states AS st (event_id, part_id, day_sent_for, hour_sent_for, start_sent_for)
VALUES (sqlc.arg(event_id), sqlc.arg(part_id), sqlc.narg(day_for), sqlc.narg(hour_for), sqlc.narg(start_for))
ON CONFLICT (event_id, part_id) DO UPDATE
    SET day_sent_for   = COALESCE(excluded.day_sent_for, st.day_sent_for),
        hour_sent_for  = COALESCE(excluded.hour_sent_for, st.hour_sent_for),
        start_sent_for = COALESCE(excluded.start_sent_for, st.start_sent_for)
WHERE (excluded.day_sent_for IS NOT NULL AND st.day_sent_for IS DISTINCT FROM excluded.day_sent_for)
   OR (excluded.hour_sent_for IS NOT NULL AND st.hour_sent_for IS DISTINCT FROM excluded.hour_sent_for)
   OR (excluded.start_sent_for IS NOT NULL AND st.start_sent_for IS DISTINCT FROM excluded.start_sent_for);

-- name: ListEventsNearStart :many
-- Events with a start, or an opening of a part, within a day ahead or an hour behind, with or without an end, which
-- nobody finished by hand.
SELECT e.id
FROM events e
WHERE e.lifecycle_configured
  AND e.manual_finished_at IS NULL
  AND (e.finish_at IS NULL OR e.finish_at > sqlc.arg(now)::timestamptz)
  AND ((e.start_at > sqlc.arg(now)::timestamptz - INTERVAL '1 hour'
        AND e.start_at <= sqlc.arg(now)::timestamptz + INTERVAL '24 hours')
    OR EXISTS (SELECT 1
               FROM event_stages s
               WHERE s.event_id = e.id
                 AND s.opens_at > sqlc.arg(now)::timestamptz - INTERVAL '1 hour'
                 AND s.opens_at <= sqlc.arg(now)::timestamptz + INTERVAL '24 hours'));

-- name: ListOpenModuleNoticeRefs :many
-- The subjects of the notices "participants see no task" that nobody closed yet.
SELECT DISTINCT subject_ref::text AS subject_ref
FROM in_app_notifications
WHERE notification_type = 'event.modules.none_visible'
  AND action_required
  AND resolved_at IS NULL
  AND subject_ref IS NOT NULL;
