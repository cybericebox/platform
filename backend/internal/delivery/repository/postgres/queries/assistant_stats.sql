-- name: ListAssistantStatsDefaults :many
-- The platform default mode of every source that has one set (the others are off).
SELECT source, mode
FROM assistant_stats_defaults
ORDER BY source;

-- name: UpsertAssistantStatsDefault :execrows
-- Sets the platform default mode of a source.
INSERT INTO assistant_stats_defaults (source, mode, updated_at)
VALUES (sqlc.arg(source), sqlc.arg(mode), sqlc.arg(updated_at))
ON CONFLICT (source) DO UPDATE SET mode = EXCLUDED.mode, updated_at = EXCLUDED.updated_at;

-- name: GetEventAssistantStatsMode :one
-- The event's own mode; no row: it follows the platform default.
SELECT mode
FROM event_assistant_stats
WHERE event_id = sqlc.arg(event_id);

-- name: SetEventAssistantStatsMode :execrows
-- Sets the event's own mode (0 rows: no such event).
INSERT INTO event_assistant_stats (event_id, mode, updated_at)
SELECT e.id, sqlc.arg(mode), sqlc.arg(updated_at)
FROM events e
WHERE e.id = sqlc.arg(event_id)
ON CONFLICT (event_id) DO UPDATE SET mode = EXCLUDED.mode, updated_at = EXCLUDED.updated_at;

-- name: ClearEventAssistantStatsMode :execrows
-- The event follows the platform default again.
DELETE
FROM event_assistant_stats
WHERE event_id = sqlc.arg(event_id);

-- name: ListAssistantStatsEnabledEventTasks :many
-- The tasks (exercise and pinned version) of the events whose collection is on (final or continuous), whether or not
-- they have anything to send yet, and of the kept facts whose collection was on. exercise_ids empty: all of them.
SELECT ee.exercise_id, ee.exercise_version_id
FROM events e
         LEFT JOIN event_assistant_stats m ON m.event_id = e.id
         JOIN event_exercises ee ON ee.event_id = e.id AND ee.status <> 2
WHERE COALESCE(m.mode, sqlc.arg(default_mode)::smallint) >= 2
  AND (cardinality(sqlc.arg(exercise_ids)::uuid[]) = 0 OR ee.exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[]))
UNION
SELECT f.exercise_id, f.exercise_version_id
FROM assistant_task_facts f
WHERE f.collection_on
  AND (cardinality(sqlc.arg(exercise_ids)::uuid[]) = 0 OR f.exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[]));

-- name: ListAssistantStatsTeamFacts :many
-- What each engaged team did with each task of the events whose collection is on and due: continuous while the event has
-- started, final once it has ended. One row per (task, team); the team is not in the row, and only ranked teams count
-- (no moderators, no hidden teams, no team with a member in excluded_users: the participants who refused). Times are
-- seconds from the team's first opening of the task to its last solved subtask, NULL when it did not solve all of them.
-- event_id, event_exercise_id and team_id are for the caller only (it turns them into the random per-event team_ref and drops them).
-- wrong_submissions are the team's wrong answers (before its solve, when it solved the task). The lab figures come from the
-- status log of the task's labs (ready_seconds: from the first lab record to the first ready; NULL while never ready;
-- restarts: the highest recreate generation; broken: a lab of the team failed); has_lab is false for a task without a lab.
-- state_checks lists the state-checked subtasks (a state subtask has no flag): their ref and the seconds from the lab being
-- ready to the pass (NULL when it did not pass).
-- An event whose facts are kept is left out. keep_event set: that event alone, whatever its mode and whether or not it is
-- kept (the caller is keeping its facts).
WITH eligible AS (
    SELECT e.id
    FROM events e
             LEFT JOIN event_assistant_stats m ON m.event_id = e.id
    WHERE event_started(e.start_at, e.start_mode, e.started_at, sqlc.arg(as_of)::timestamptz)
      AND (e.id = sqlc.narg(keep_event)::uuid
        OR (sqlc.narg(keep_event)::uuid IS NULL
            AND NOT EXISTS (SELECT 1 FROM assistant_stats_kept_events k WHERE k.event_id = e.id)
            AND (COALESCE(m.mode, sqlc.arg(default_mode)::smallint) = 3
                OR (COALESCE(m.mode, sqlc.arg(default_mode)::smallint) = 2
                    AND ((e.manual_finished_at IS NOT NULL AND e.manual_finished_at <= sqlc.arg(as_of)::timestamptz)
                        OR (e.finish_at IS NOT NULL AND e.finish_at <= sqlc.arg(as_of)::timestamptz))))))
), teams AS (
    SELECT t.id, t.event_id
    FROM event_teams t
             JOIN eligible el ON el.id = t.event_id
    WHERE NOT t.moderators
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
      AND NOT EXISTS (SELECT 1
                      FROM event_participants p
                      WHERE p.team_id = t.id
                        AND p.user_id = ANY (sqlc.arg(excluded_users)::uuid[]))
), tasks AS (
    SELECT ee.id AS event_exercise_id, ee.event_id, ee.exercise_id, ee.exercise_version_id,
           count(ec.id) AS subtasks
    FROM event_exercises ee
             JOIN eligible el ON el.id = ee.event_id
             JOIN event_challenges ec ON ec.event_exercise_id = ee.id AND ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
    WHERE ee.status <> 2
      AND (cardinality(sqlc.arg(exercise_ids)::uuid[]) = 0 OR ee.exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[]))
    GROUP BY ee.id, ee.event_id, ee.exercise_id, ee.exercise_version_id
), attempts AS (
    SELECT ec.event_exercise_id, a.event_team_id AS team_id, count(*) AS attempts
    FROM effective_challenge_attempts a
             JOIN team_challenges tc ON tc.id = a.team_challenge_id
             JOIN event_challenges ec ON ec.id = tc.event_challenge_id
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = a.event_team_id
    WHERE a.received_at < sqlc.arg(as_of)::timestamptz
    GROUP BY ec.event_exercise_id, a.event_team_id
), solves AS (
    SELECT ec.event_exercise_id, tc.event_team_id AS team_id, count(*) AS solved, max(s.solved_at) AS done_at
    FROM team_challenge_solves s
             JOIN team_challenges tc ON tc.id = s.team_challenge_id
             JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.published
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = tc.event_team_id
    WHERE s.solved_at < sqlc.arg(as_of)::timestamptz
    GROUP BY ec.event_exercise_id, tc.event_team_id
), opens AS (
    SELECT ec.event_exercise_id, o.team_id, min(o.at) AS opened_at
    FROM event_activity o
             JOIN event_challenges ec ON ec.id = o.subject_id
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = o.team_id
    WHERE o.kind = 'task_opened'
      AND o.subject_id IS NOT NULL
      AND o.at < sqlc.arg(as_of)::timestamptz
    GROUP BY ec.event_exercise_id, o.team_id
), wrongs AS (
    SELECT ec.event_exercise_id, a.event_team_id AS team_id, count(*) AS wrongs
    FROM effective_challenge_attempts a
             JOIN team_challenges tc ON tc.id = a.team_challenge_id
             JOIN event_challenges ec ON ec.id = tc.event_challenge_id
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = a.event_team_id
             LEFT JOIN solves so ON so.event_exercise_id = ec.event_exercise_id AND so.team_id = a.event_team_id
    WHERE a.judged_wrong
      AND a.received_at < sqlc.arg(as_of)::timestamptz
      AND (so.solved IS NULL OR so.solved < tasks.subtasks OR a.received_at <= so.done_at)
    GROUP BY ec.event_exercise_id, a.event_team_id
), labs AS (
    SELECT ec.event_exercise_id, x.team_id,
           min(x.at)                                  AS started_at,
           min(x.at) FILTER (WHERE x.to_status = 1)   AS ready_at,
           max(x.generation)::bigint                  AS restarts,
           COALESCE(bool_or(x.to_status = 2), false)  AS broken
    FROM event_stand_transitions x
             JOIN event_challenges ec ON ec.id = x.challenge_id
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = x.team_id
    WHERE x.source = 'lab'
      AND x.at < sqlc.arg(as_of)::timestamptz
    GROUP BY ec.event_exercise_id, x.team_id
), hints AS (
    SELECT ec.event_exercise_id, h.event_team_id AS team_id, count(*) AS hints
    FROM team_challenge_hint_unlocks h
             JOIN event_challenges ec ON ec.id = h.event_challenge_id
             JOIN tasks ON tasks.event_exercise_id = ec.event_exercise_id
             JOIN teams ON teams.id = h.event_team_id
    WHERE h.unlocked_at < sqlc.arg(as_of)::timestamptz
    GROUP BY ec.event_exercise_id, h.event_team_id
)
SELECT tasks.exercise_id,
       tasks.exercise_version_id,
       tasks.event_id,
       tasks.event_exercise_id,
       teams.id                                                                    AS team_id,
       tasks.subtasks::bigint                                                      AS subtasks,
       COALESCE(at.attempts, 0)::bigint                                            AS attempts,
       COALESCE(wr.wrongs, 0)::bigint                                              AS wrong_submissions,
       (lb.team_id IS NOT NULL)::bool                                              AS has_lab,
       COALESCE(EXTRACT(EPOCH FROM (lb.ready_at - lb.started_at)), 0)::float8      AS ready_seconds,
       (lb.ready_at IS NOT NULL)::bool                                             AS has_ready_seconds,
       COALESCE(lb.restarts, 0)::bigint                                            AS restarts,
       COALESCE(lb.broken, false)::bool                                            AS broken,
       sc.checks::jsonb                                                            AS state_checks,
       COALESCE(so.solved, 0)::bigint                                              AS solved_subtasks,
       COALESCE(CASE WHEN so.solved = tasks.subtasks AND op.opened_at IS NOT NULL AND op.opened_at <= so.done_at
                         THEN EXTRACT(EPOCH FROM (so.done_at - op.opened_at)) END, 0)::float8 AS solve_seconds,
       COALESCE(so.solved = tasks.subtasks AND op.opened_at IS NOT NULL AND op.opened_at <= so.done_at, false)::bool AS has_solve_seconds,
       COALESCE(hi.hints, 0)::bigint                                               AS hints
FROM tasks
         JOIN teams ON teams.event_id = tasks.event_id
         LEFT JOIN attempts at ON at.event_exercise_id = tasks.event_exercise_id AND at.team_id = teams.id
         LEFT JOIN solves so ON so.event_exercise_id = tasks.event_exercise_id AND so.team_id = teams.id
         LEFT JOIN opens op ON op.event_exercise_id = tasks.event_exercise_id AND op.team_id = teams.id
         LEFT JOIN hints hi ON hi.event_exercise_id = tasks.event_exercise_id AND hi.team_id = teams.id
         LEFT JOIN wrongs wr ON wr.event_exercise_id = tasks.event_exercise_id AND wr.team_id = teams.id
         LEFT JOIN labs lb ON lb.event_exercise_id = tasks.event_exercise_id AND lb.team_id = teams.id
         CROSS JOIN LATERAL (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
            'subtask_ref', ec.task_id::text,
            'time_to_pass_s', CASE WHEN ts.solved_at IS NOT NULL AND lb.ready_at IS NOT NULL AND ts.solved_at >= lb.ready_at
                                       THEN EXTRACT(EPOCH FROM (ts.solved_at - lb.ready_at)) END
        ) ORDER BY ec.order_index), '[]'::jsonb) AS checks
    FROM event_challenges ec
             JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = teams.id
             LEFT JOIN team_challenge_solves ts ON ts.team_challenge_id = tc.id AND ts.solved_at < sqlc.arg(as_of)::timestamptz
    WHERE ec.event_exercise_id = tasks.event_exercise_id
      AND ec.published
      AND tc.expected_flag = ''
) sc
WHERE at.attempts IS NOT NULL
   OR so.solved IS NOT NULL
   OR op.opened_at IS NOT NULL;

-- name: ClaimAssistantStatsKeptEvent :execrows
-- Marks an event's facts as kept; 0 rows: kept already, or no such event. The caller inserts the facts in the same
-- transaction, so an event is kept exactly once or not at all.
INSERT INTO assistant_stats_kept_events (event_id)
SELECT e.id
FROM events e
WHERE e.id = sqlc.arg(event_id)
ON CONFLICT (event_id) DO NOTHING;

-- name: ListAssistantStatsEventsToKeep :many
-- The events that finished before the cutoff (the same effective finish as the retention purges) and are not kept yet, in
-- id order after after_id.
SELECT e.id
FROM events e
WHERE e.lifecycle_configured
  AND LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
  AND e.id > sqlc.arg(after_id)::uuid
  AND NOT EXISTS (SELECT 1 FROM assistant_stats_kept_events k WHERE k.event_id = e.id)
ORDER BY e.id
LIMIT sqlc.arg(batch_size);

-- name: InsertAssistantTaskFacts :exec
-- Keeps the per-team facts of tasks. The rows name no event, team or person; their ids are random.
INSERT INTO assistant_task_facts (exercise_id, exercise_version_id, image, collection_on, subtasks, attempts,
                                  solved_subtasks, solve_seconds, hints, wrong_submissions, has_lab, lab_ready_seconds,
                                  lab_restarts, lab_broken, state_checks, egress_used, vpn_bytes, devices_touched,
                                  console_minutes)
SELECT x.exercise_id, x.exercise_version_id, x.image, x.collection_on, x.subtasks, x.attempts,
       x.solved_subtasks, x.solve_seconds, x.hints, x.wrong_submissions, x.has_lab, x.lab_ready_seconds,
       x.lab_restarts, x.lab_broken, x.state_checks, x.egress_used, x.vpn_bytes, x.devices_touched,
       x.console_minutes
FROM jsonb_to_recordset(sqlc.arg(facts)::jsonb) AS x(
    exercise_id uuid, exercise_version_id uuid, image text, collection_on boolean, subtasks bigint, attempts bigint,
    solved_subtasks bigint, solve_seconds double precision, hints bigint, wrong_submissions bigint, has_lab boolean,
    lab_ready_seconds double precision, lab_restarts bigint, lab_broken boolean, state_checks jsonb,
    egress_used boolean, vpn_bytes double precision, devices_touched double precision,
    console_minutes double precision);

-- name: ListAssistantTaskFacts :many
-- The kept facts that may be sent (their collection was on). exercise_ids empty: all of them.
SELECT *
FROM assistant_task_facts
WHERE collection_on
  AND (cardinality(sqlc.arg(exercise_ids)::uuid[]) = 0 OR exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[]));

-- name: ListAssistantStatsTaskVersions :many
-- The variants (their topologies name the images) of the versions that are about to be reported.
SELECT id, variants
FROM exercise_versions
WHERE id = ANY (sqlc.arg(version_ids)::uuid[]);

-- name: ListAssistantStatsTeamRefs :many
-- The random ids teams already have in the statistics of these events.
SELECT event_id, team_id, ref
FROM assistant_stats_team_refs
WHERE event_id = ANY (sqlc.arg(event_ids)::uuid[]);

-- name: InsertAssistantStatsTeamRefs :exec
-- Gives teams their id in the statistics of an event. A team that has one already keeps it (a second writer loses).
INSERT INTO assistant_stats_team_refs (event_id, team_id, ref, created_at)
SELECT (x ->> 'event_id')::uuid, (x ->> 'team_id')::uuid, x ->> 'ref', sqlc.arg(now)::timestamptz
FROM jsonb_array_elements(sqlc.arg(refs)::jsonb) AS x
ON CONFLICT (event_id, team_id) DO NOTHING;
