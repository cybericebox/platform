-- What the events made of one catalog module. The definitions are those of the platform task analytics
-- (platform_analytics_tasks.sql): competing teams only (not hidden, not the moderators team, admitted). The
-- demonstration writes no team data, so it never appears. A copy of an event is an event of its own.

-- name: ListExerciseStatisticsEvents :many
-- The configured events that have the module now, newest first.
SELECT e.id,
       COALESCE(NULLIF(e.internal_name, ''), e.name)::text AS name,
       e.start_at
FROM events e
WHERE e.lifecycle_configured
  AND EXISTS (SELECT 1 FROM event_exercises ee
              WHERE ee.event_id = e.id AND ee.exercise_id = sqlc.arg(exercise_id) AND ee.status <> 2)
ORDER BY e.start_at DESC, e.id;

-- name: ListExerciseStatisticsTasks :many
-- One row per task of the module that an event published. The figures of a task take the events the caller may not
-- see only when those hold at least min_teams teams of the task together: fewer could be read by taking one's own
-- events away from the total. all_teams is the plain number of teams over all tasks. median_solve_secs is -1 while
-- nobody solved it.
WITH chal AS (
    SELECT ec.id AS challenge_id, ee.event_id, ec.task_id,
           COALESCE(ec.snapshot ->> 'name', '')       AS task_name,
           COALESCE(ec.snapshot ->> 'difficulty', '') AS difficulty,
           COALESCE(pinned.published_at, pinned.created_at) AS version_at,
           (sqlc.arg(all_events)::boolean OR ee.event_id = ANY (sqlc.arg(visible_events)::uuid[])) AS visible
    FROM event_exercises ee
    JOIN events e ON e.id = ee.event_id AND e.lifecycle_configured
    JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
    JOIN event_challenges ec ON ec.event_exercise_id = ee.id AND ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
    WHERE ee.exercise_id = sqlc.arg(exercise_id)
      AND ee.status <> 2
), attempts AS (
    SELECT tc.event_challenge_id AS challenge_id, a.event_team_id AS team_id,
           count(*) AS attempts, min(a.received_at) AS first_at
    FROM effective_challenge_attempts a
    JOIN team_challenges tc ON tc.id = a.team_challenge_id
    JOIN event_teams t ON t.id = a.event_team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE tc.event_challenge_id IN (SELECT challenge_id FROM chal)
    GROUP BY tc.event_challenge_id, a.event_team_id
), opens AS (
    SELECT o.subject_id AS challenge_id, o.team_id, min(o.at) AS first_at
    FROM event_activity o
    JOIN event_teams t ON t.id = o.team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE o.event_id IN (SELECT event_id FROM chal)
      AND o.kind = 'task_opened'
      AND o.subject_id IN (SELECT challenge_id FROM chal)
    GROUP BY o.subject_id, o.team_id
), solves AS (
    SELECT tc.event_challenge_id AS challenge_id, tc.event_team_id AS team_id, s.solved_at
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    JOIN event_teams t ON t.id = tc.event_team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE tc.event_challenge_id IN (SELECT challenge_id FROM chal)
), played AS (
    SELECT c.task_id, c.event_id, c.visible, g.challenge_id, g.team_id
    FROM (SELECT challenge_id, team_id FROM attempts
          UNION
          SELECT challenge_id, team_id FROM opens
          UNION
          SELECT challenge_id, team_id FROM solves) g
    JOIN chal c ON c.challenge_id = g.challenge_id
), open_tasks AS (
    SELECT task_id FROM played WHERE NOT visible GROUP BY task_id HAVING count(DISTINCT team_id) >= sqlc.arg(min_teams)::bigint
), counted AS (
    SELECT p.task_id, p.challenge_id, p.team_id
    FROM played p
    WHERE p.visible OR p.task_id IN (SELECT task_id FROM open_tasks)
), hinted AS (
    SELECT DISTINCT h.event_challenge_id AS challenge_id, h.event_team_id AS team_id
    FROM team_challenge_hint_unlocks h
    WHERE h.event_challenge_id IN (SELECT challenge_id FROM chal)
), solve_times AS (
    SELECT p.task_id, EXTRACT(EPOCH FROM (s.solved_at - LEAST(a.first_at, o.first_at))) AS secs
    FROM counted p
    JOIN solves s ON s.challenge_id = p.challenge_id AND s.team_id = p.team_id
    LEFT JOIN attempts a ON a.challenge_id = p.challenge_id AND a.team_id = p.team_id
    LEFT JOIN opens o ON o.challenge_id = p.challenge_id AND o.team_id = p.team_id
), metadata AS (
    SELECT DISTINCT ON (task_id) task_id, task_name, difficulty
    FROM chal
    ORDER BY task_id, version_at DESC, event_id, challenge_id
)
SELECT m.task_id,
       m.task_name::text  AS task_name,
       m.difficulty::text AS difficulty,
       (SELECT count(*) FROM counted p WHERE p.task_id = m.task_id)::bigint AS teams,
       (SELECT count(*) FROM counted p JOIN solves s ON s.challenge_id = p.challenge_id AND s.team_id = p.team_id
        WHERE p.task_id = m.task_id)::bigint                                AS solved,
       COALESCE((SELECT sum(a.attempts) FROM counted p JOIN attempts a ON a.challenge_id = p.challenge_id AND a.team_id = p.team_id
                 WHERE p.task_id = m.task_id), 0)::bigint                   AS attempts,
       (SELECT count(*) FROM counted p JOIN hinted h ON h.challenge_id = p.challenge_id AND h.team_id = p.team_id
        WHERE p.task_id = m.task_id)::bigint                                AS hinted,
       COALESCE((SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY st.secs)) FROM solve_times st
                 WHERE st.task_id = m.task_id AND st.secs >= 0), -1)::bigint AS median_solve_secs,
       (SELECT count(DISTINCT p.team_id) FROM played p)::bigint              AS all_teams
FROM metadata m
ORDER BY m.task_name, m.task_id;

-- name: GetExerciseStatisticsSolvedAll :one
-- The teams that solved every practical task of the module their event published, and out of how many. The events
-- the caller may not see count only when they hold at least min_teams teams together.
WITH chal AS (
    SELECT ec.id AS challenge_id, ee.event_id, ec.task_id,
           COALESCE(ec.snapshot ->> 'name', '')       AS task_name,
           COALESCE(ec.snapshot ->> 'difficulty', '') AS difficulty,
           COALESCE(pinned.published_at, pinned.created_at) AS version_at,
           (sqlc.arg(all_events)::boolean OR ee.event_id = ANY (sqlc.arg(visible_events)::uuid[])) AS visible
    FROM event_exercises ee
    JOIN events e ON e.id = ee.event_id AND e.lifecycle_configured
    JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
    JOIN event_challenges ec ON ec.event_exercise_id = ee.id AND ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
    WHERE ee.exercise_id = sqlc.arg(exercise_id)
      AND ee.status <> 2
), attempts AS (
    SELECT tc.event_challenge_id AS challenge_id, a.event_team_id AS team_id,
           count(*) AS attempts, min(a.received_at) AS first_at
    FROM effective_challenge_attempts a
    JOIN team_challenges tc ON tc.id = a.team_challenge_id
    JOIN event_teams t ON t.id = a.event_team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE tc.event_challenge_id IN (SELECT challenge_id FROM chal)
    GROUP BY tc.event_challenge_id, a.event_team_id
), opens AS (
    SELECT o.subject_id AS challenge_id, o.team_id, min(o.at) AS first_at
    FROM event_activity o
    JOIN event_teams t ON t.id = o.team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE o.event_id IN (SELECT event_id FROM chal)
      AND o.kind = 'task_opened'
      AND o.subject_id IN (SELECT challenge_id FROM chal)
    GROUP BY o.subject_id, o.team_id
), solves AS (
    SELECT tc.event_challenge_id AS challenge_id, tc.event_team_id AS team_id, s.solved_at
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    JOIN event_teams t ON t.id = tc.event_team_id AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
    WHERE tc.event_challenge_id IN (SELECT challenge_id FROM chal)
), played AS (
    SELECT c.task_id, c.event_id, c.visible, g.challenge_id, g.team_id
    FROM (SELECT challenge_id, team_id FROM attempts
          UNION
          SELECT challenge_id, team_id FROM opens
          UNION
          SELECT challenge_id, team_id FROM solves) g
    JOIN chal c ON c.challenge_id = g.challenge_id
), counted AS (
    SELECT DISTINCT p.event_id, p.team_id
    FROM played p
    WHERE p.visible
       OR (SELECT count(DISTINCT f.team_id) FROM played f WHERE NOT f.visible) >= sqlc.arg(min_teams)::bigint
)
SELECT count(*)::bigint AS teams,
       count(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM chal c
           WHERE c.event_id = counted.event_id
             AND NOT EXISTS (SELECT 1 FROM solves s WHERE s.challenge_id = c.challenge_id AND s.team_id = counted.team_id)
       ))::bigint AS solved
FROM counted;
