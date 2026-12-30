-- name: SetExerciseTaskMark :execrows
-- Marks the task of the event as wrong; a standing mark of the same version takes the new comment. No rows: the event
-- has no such task.
INSERT INTO exercise_task_flags (id, exercise_id, exercise_version_id, task_id, event_id, event_name, event_challenge_id, comment, marked_by, marked_at)
SELECT sqlc.arg(id), ee.exercise_id, ee.exercise_version_id, ec.task_id, ee.event_id, ev.name, ec.id, sqlc.arg(comment), sqlc.narg(marked_by), sqlc.arg(marked_at)
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
JOIN events ev ON ev.id = ee.event_id
WHERE ec.id = sqlc.arg(event_challenge_id)
  AND ee.id = sqlc.arg(event_exercise_id)
  AND ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
ON CONFLICT (event_id, event_challenge_id, exercise_version_id) WHERE cleared_at IS NULL
    DO UPDATE SET comment = EXCLUDED.comment, marked_by = EXCLUDED.marked_by, marked_at = EXCLUDED.marked_at;

-- name: ClearExerciseTaskMark :execrows
UPDATE exercise_task_flags
SET cleared_at = sqlc.arg(cleared_at)::timestamptz, cleared_by = sqlc.narg(cleared_by)
WHERE event_id = sqlc.arg(event_id)
  AND event_challenge_id = sqlc.arg(event_challenge_id)
  AND cleared_at IS NULL;

-- name: ListStandingExerciseTaskMarks :many
-- The marks the event's tasks carry now: a task moved to another version of its module no longer shows the old one.
SELECT m.event_challenge_id, m.comment, m.marked_at
FROM exercise_task_flags m
JOIN event_challenges ec ON ec.id = m.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.exercise_version_id = m.exercise_version_id
WHERE m.event_id = sqlc.arg(event_id)
  AND m.cleared_at IS NULL;
