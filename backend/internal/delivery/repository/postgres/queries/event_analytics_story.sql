-- Event analytics, the story of the event (the report, docs/EVENT-ANALYTICS.md §6.8). Only the competing teams count
-- (event_team_visible). A withdrawn question is not a task of the story, and an annulled answer (correct by itself,
-- then taken away by a decision) is neither an answer nor a mistake. Answer texts are never read.

-- name: ListEventStoryTasks :many
SELECT ec.id                                            AS challenge_id,
       COALESCE(ec.snapshot ->> 'name', '')::text       AS name,
       COALESCE(ec.snapshot ->> 'difficulty', '')::text AS difficulty,
       ec.points::integer                               AS points,
       ee.id                                            AS module_id,
       pinned.name::text                                AS module_name
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
WHERE ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6 AND NOT event_question_withdrawn(ec.id)
ORDER BY ee.sort_order, ee.created_at, ee.id, ec.order_index, ec.id;

-- name: ListEventStoryTeamTasks :many
-- One row per competing team and task it answered or solved. The solver is the author of the earliest accepted
-- answer; points are what the scoreboard gives for the solve. The epoch means "not solved" and "never opened".
WITH teams AS (
    SELECT t.id FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id)
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
), attempts AS (
    SELECT a.team_challenge_id, count(*) AS answers, count(*) FILTER (WHERE a.judged_wrong) AS wrong
    FROM effective_challenge_attempts a
    JOIN teams ON teams.id = a.event_team_id
    WHERE a.event_id = sqlc.arg(event_id) AND NOT (a.automatic_correct AND NOT a.effective_correct)
    GROUP BY a.team_challenge_id
), scores AS (
    SELECT s.team_challenge_id::uuid AS team_challenge_id, s.points::integer AS points
    FROM event_solved_scores_at(sqlc.arg(event_id)::uuid, NULL, NULL) s
    WHERE s.solve
)
SELECT tc.event_team_id                       AS team_id,
       tc.event_challenge_id                  AS challenge_id,
       COALESCE(attempts.answers, 0)::bigint  AS answers,
       COALESCE(attempts.wrong, 0)::bigint    AS wrong,
       COALESCE(solved.solved_at, 'epoch'::timestamptz)::timestamptz AS solved_at,
       COALESCE(scores.points, 0)::bigint     AS points,
       COALESCE((SELECT min(o.at) FROM event_activity o
                 WHERE o.event_id = sqlc.arg(event_id) AND o.team_id = tc.event_team_id AND o.kind = 'task_opened'
                   AND o.subject_id = tc.event_challenge_id), 'epoch'::timestamptz)::timestamptz AS opened_at,
       COALESCE(solver.user_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS solver_id,
       COALESCE(event_participant_public_name(sqlc.arg(event_id)::uuid, solver.user_id), '')::text AS solver_name,
       (SELECT count(*) FROM team_challenge_hint_unlocks h WHERE h.team_challenge_id = tc.id)::bigint AS hints,
       (SELECT count(*) FROM team_challenge_hint_unlocks h
        WHERE h.team_challenge_id = tc.id AND h.unlocked_at <= solved.solved_at)::bigint AS hints_before_solve
FROM team_challenges tc
JOIN teams ON teams.id = tc.event_team_id
LEFT JOIN attempts ON attempts.team_challenge_id = tc.id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
LEFT JOIN scores ON scores.team_challenge_id = tc.id
LEFT JOIN LATERAL (
    SELECT a.user_id FROM effective_challenge_attempts a
    WHERE a.team_challenge_id = tc.id AND a.effective_correct
    ORDER BY a.received_at, a.id LIMIT 1
) solver ON solved.team_challenge_id IS NOT NULL
WHERE tc.event_id = sqlc.arg(event_id)
  AND (attempts.team_challenge_id IS NOT NULL OR solved.team_challenge_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM team_challenge_hint_unlocks h WHERE h.team_challenge_id = tc.id));

-- name: GetEventStoryPeople :one
-- People, not teams: registered to the event; approved in a competing team; opened a task or answered; gave an
-- accepted answer.
WITH competing AS (
    SELECT p.user_id
    FROM event_participants p
    JOIN event_teams t ON t.id = p.team_id
    WHERE p.event_id = sqlc.arg(event_id) AND p.status = 2
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
)
SELECT (SELECT count(*) FROM event_participants p
        LEFT JOIN event_teams t ON t.id = p.team_id
        WHERE p.event_id = sqlc.arg(event_id) AND NOT (p.invited AND p.status = 1)
          AND NOT COALESCE(t.moderators, false) AND NOT COALESCE(t.hidden, false))::bigint AS registered,
       (SELECT count(*) FROM competing)::bigint AS in_teams,
       (SELECT count(*) FROM competing c
        WHERE EXISTS (SELECT 1 FROM event_activity o
                      WHERE o.event_id = sqlc.arg(event_id) AND o.user_id = c.user_id AND o.kind = 'task_opened')
           OR EXISTS (SELECT 1 FROM challenge_attempts a
                      WHERE a.event_id = sqlc.arg(event_id) AND a.user_id = c.user_id))::bigint AS entered,
       (SELECT count(*) FROM competing c
        WHERE EXISTS (SELECT 1 FROM effective_challenge_attempts a
                      WHERE a.event_id = sqlc.arg(event_id) AND a.user_id = c.user_id AND a.effective_correct))::bigint AS scored;
