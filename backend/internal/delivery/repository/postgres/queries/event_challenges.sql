-- name: CreateEventChallenge :one
INSERT INTO event_challenges (id, event_exercise_id, task_id, order_index, points, hints_enabled, published, snapshot, created_at,
                              hints, hint_costs, task_type)
VALUES (sqlc.arg(id), sqlc.arg(event_exercise_id), sqlc.arg(task_id), sqlc.arg(order_index), sqlc.arg(points),
        sqlc.arg(hints_enabled), sqlc.arg(published), sqlc.arg(snapshot), sqlc.arg(created_at),
        COALESCE(sqlc.narg(hints)::jsonb, '[]'::jsonb), COALESCE(sqlc.narg(hint_costs)::jsonb, '{}'::jsonb), sqlc.arg(task_type))
RETURNING *;

-- name: ListEventChallenges :many
SELECT *
FROM event_challenges
WHERE event_exercise_id = sqlc.arg(event_exercise_id)
ORDER BY order_index ASC;

-- name: GetEventChallengeByID :one
SELECT *
FROM event_challenges
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: GetEventChallengeForEvent :one
SELECT ec.*
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ec.id = sqlc.arg(id)
  AND ee.event_id = sqlc.arg(event_id);

-- name: IsEventChallengePublished :one
SELECT published FROM event_challenges WHERE id = sqlc.arg(id);

-- name: GetEventChallengeAccess :one
-- Publication and the stage phase of the task's set at the given moment (the request time), for the submission gate.
SELECT ec.published,
       ee.stage_id,
       event_part_phase(stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) AS phase
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
LEFT JOIN event_stages stage ON stage.id = ee.stage_id
WHERE ec.id = sqlc.arg(id);

-- name: UpdateEventChallenge :one
UPDATE event_challenges
SET points = sqlc.arg(points),
    hints_enabled = sqlc.arg(hints_enabled),
    published = sqlc.arg(published),
    max_flag_attempts = sqlc.narg(max_flag_attempts),
    points_manual     = sqlc.arg(points_manual)
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id)
RETURNING *;

-- name: UpdateEventChallengeScoring :one
UPDATE event_challenges
SET scoring_mode = sqlc.narg(scoring_mode),
    dynamic_algorithm = sqlc.narg(dynamic_algorithm),
    dynamic_min_percent = sqlc.narg(dynamic_min_percent),
    dynamic_floor_at_percent = sqlc.narg(dynamic_floor_at_percent)
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id)
RETURNING *;

-- name: GetEventContentStatistics :one
-- Content counters intentionally read accepted solve projections, never raw
-- attempts. A rejected or later-reversed submission therefore cannot inflate
-- a landing-page statistic. Only published tasks and visible (admitted, not hidden) teams count, and, while the
-- results are frozen, only solves before the freeze (cutoff); a hidden or unpublished one is no public news.
-- published_max_points sums each published task's top value: its own points (the maximum in every scoring mode) and
-- the bonus of the first place where the task gives one.
WITH challenges AS (
    SELECT count(*)::bigint AS challenge_count,
           count(*) FILTER (WHERE ec.published AND ee.open_mode <> 4)::bigint AS published_challenge_count,
           -- the tasks the results count: the ones answered by a flag
           count(*) FILTER (WHERE ec.published AND ee.open_mode <> 4 AND ec.task_type = 0)::bigint AS published_flag_count,
           COALESCE(sum(
               ec.points
               -- plus the bonus of the first place, where the task can give it
               + CASE WHEN e.scoring_mode IN (0, 1) AND ec.task_type = 0
                           AND (CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.scoring_mode ELSE ec.scoring_mode END) IN (0, 1)
                      THEN round(ec.points * e.first_solve_bonus_1 / 100.0)::integer
                      ELSE 0 END) FILTER (WHERE ec.published AND ee.open_mode <> 4), 0)::bigint AS published_max_points
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id
    JOIN events e ON e.id = ee.event_id
    WHERE ee.event_id = sqlc.arg(event_id)
      AND ec.task_type <> 6
      -- the tasks a module's setting hides now are not counted
      AND NOT ec.id = ANY (COALESCE(sqlc.arg(hidden)::uuid[], '{}'))
), solves AS (
    SELECT count(DISTINCT tc.event_challenge_id)::bigint AS solved_challenge_count,
           count(*)::bigint AS solve_count
    FROM team_challenge_solves solved
    JOIN team_challenges tc ON tc.id = solved.team_challenge_id
    JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.published
    JOIN event_teams team ON team.id = tc.event_team_id
    WHERE tc.event_id = sqlc.arg(event_id)
      AND NOT ec.id = ANY (COALESCE(sqlc.arg(hidden)::uuid[], '{}'))
      AND event_team_visible(team.hidden, team.moderators, team.event_id, team.individual, team.admitted_manually, team.admission_locked, team.member_count)
      AND (sqlc.narg(cutoff)::timestamptz IS NULL OR solved.solved_at < sqlc.narg(cutoff)::timestamptz)
)
SELECT challenges.challenge_count,
       challenges.published_challenge_count,
       challenges.published_flag_count,
       challenges.published_max_points,
       solves.solved_challenge_count,
       solves.solve_count
FROM challenges
CROSS JOIN solves;

-- name: UpdateEventChallengeContent :execrows
-- A source switch refreshes the canonical snapshot and hints in place; the
-- event's overrides (points, publish, order, group, scoring, costs) stay.
UPDATE event_challenges
SET snapshot = sqlc.arg(snapshot),
    hints     = sqlc.arg(hints),
    task_type = sqlc.arg(task_type),
    points            = sqlc.arg(points),
    points_manual     = sqlc.arg(points_manual),
    max_flag_attempts = sqlc.narg(max_flag_attempts)
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: SetEventChallengeHintCosts :execrows
UPDATE event_challenges
SET hint_costs = sqlc.arg(hint_costs)
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: ListEventExercisePrerequisites :many
-- Every prerequisite edge of one board revision in one query.
SELECT prerequisite.challenge_id, prerequisite.prerequisite_challenge_id
FROM event_challenge_prerequisites prerequisite
JOIN event_challenges ec ON ec.id = prerequisite.challenge_id
WHERE ec.event_exercise_id = sqlc.arg(event_exercise_id)
ORDER BY prerequisite.challenge_id, prerequisite.prerequisite_challenge_id;

-- name: ListEventChallengesWithAttempts :many
SELECT DISTINCT tc.event_challenge_id
FROM challenge_attempts attempt
JOIN team_challenges tc ON tc.id = attempt.team_challenge_id
WHERE tc.event_challenge_id = ANY (sqlc.arg(ids)::uuid[]);

-- name: DeleteLabBindingsForChallenges :exec
DELETE
FROM lab_bindings
WHERE event_challenge_id = ANY (sqlc.arg(ids)::uuid[]);

-- name: DeleteTeamChallengesForChallenges :exec
DELETE
FROM team_challenges
WHERE event_challenge_id = ANY (sqlc.arg(ids)::uuid[]);

-- name: DeleteEventChallengesByIDs :exec
DELETE
FROM event_challenges
WHERE id = ANY (sqlc.arg(ids)::uuid[])
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: UnpublishEventExerciseChallenges :exec
UPDATE event_challenges
SET published = false
WHERE event_exercise_id = sqlc.arg(event_exercise_id);

-- name: MaxEventChallengeOrder :one
SELECT COALESCE(max(order_index), -1)::integer
FROM event_challenges
WHERE event_exercise_id = sqlc.arg(event_exercise_id);

-- name: SetEventExerciseChallengesPublished :exec
-- A set is shown or hidden as a whole: its tasks share one infrastructure.
UPDATE event_challenges
SET published = sqlc.arg(published)
WHERE event_exercise_id = sqlc.arg(event_exercise_id);

-- name: UpdateEventChallengeTask :execrows
-- A source switch whose version re-issued the task ids (a re-import) keeps the board row and points it at the
-- task of the new version that replaces the old one.
UPDATE event_challenges
SET task_id = sqlc.arg(task_id)
WHERE id = sqlc.arg(id)
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: ListUnpublishedEventChallenges :many
-- The tasks of the event's active sets that are not published to participants yet (the readiness view).
SELECT ec.id,
       ec.event_exercise_id,
       COALESCE(ec.snapshot->>'name', '')::text AS name,
       ee.stage_id
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
  AND NOT ec.published
ORDER BY ee.created_at, ec.order_index, ec.id;

-- name: CopyEventChallenge :exec
-- A board challenge copied into another event's set: same task, order, points, scoring, hints and attempt limit; the
-- copy has no team copies, attempts or solves. Whether participants see it is decided by when its set shows; nothing
-- publishes a task later, so the mark is copied as it is.
INSERT INTO event_challenges (id, event_exercise_id, task_id, order_index, points, hints_enabled, published, snapshot, created_at,
                              scoring_mode, dynamic_algorithm, dynamic_min_percent,
                              dynamic_floor_at_percent, hints, hint_costs, max_flag_attempts, task_type, points_manual)
SELECT sqlc.arg(new_id), sqlc.arg(new_event_exercise_id), src.task_id, src.order_index, src.points, src.hints_enabled, src.published, src.snapshot, sqlc.arg(now),
       src.scoring_mode, src.dynamic_algorithm, src.dynamic_min_percent,
       src.dynamic_floor_at_percent, src.hints, src.hint_costs, src.max_flag_attempts, src.task_type, src.points_manual
FROM event_challenges src
WHERE src.id = sqlc.arg(source_id);

-- name: ListEventChallengePrerequisitePairs :many
-- Every prerequisite pair among the challenges of an event.
SELECT p.challenge_id, p.prerequisite_challenge_id
FROM event_challenge_prerequisites p
JOIN event_challenges c ON c.id = p.challenge_id
JOIN event_exercises e ON e.id = c.event_exercise_id
WHERE e.event_id = sqlc.arg(event_id)
  AND e.status = 0;

-- name: ApplyEventPointsTable :execrows
-- Every task whose value was not set by hand takes the value its difficulty has in the event's table.
UPDATE event_challenges ec
SET points = (e.points_by_difficulty ->> (ec.snapshot ->> 'difficulty'))::integer
FROM event_exercises ee
         JOIN events e ON e.id = ee.event_id
WHERE ec.event_exercise_id = ee.id
  AND ee.event_id = sqlc.arg(event_id)
  AND ee.status <> 2
  AND ec.task_type = 0
  AND NOT ec.points_manual
  AND (sqlc.narg(ids)::uuid[] IS NULL OR ec.id = ANY (sqlc.narg(ids)::uuid[]))
  AND (e.points_by_difficulty ->> (ec.snapshot ->> 'difficulty')) IS NOT NULL
  -- only what moves is written, so the count says whether any value changed
  AND ec.points IS DISTINCT FROM (e.points_by_difficulty ->> (ec.snapshot ->> 'difficulty'))::integer;

-- name: EventTasksUseTimeDecay :one
-- Whether a task of a connected set is scored by time on its own; such a task needs the end of the last part.
SELECT EXISTS (SELECT 1
               FROM event_challenges ec
                        JOIN event_exercises ee ON ee.id = ec.event_exercise_id
               WHERE ee.event_id = sqlc.arg(event_id)
                 AND ee.status = 0
                 AND ec.scoring_mode = 3);
