-- name: ListFairPlayTasks :many
-- The names of the tasks the page of the jury may name: a case names a task by its id, and the page shows its name. Only a task that a
-- team has been given (opened, or tried) or that a case or an appeal of the event names: the name of a task no team sees yet stays
-- with the organisers.
SELECT c.id, COALESCE(c.snapshot ->> 'name', '')::text AS name, e.id AS module_id, pinned.name::text AS module_name
FROM event_challenges c
         JOIN event_exercises e ON e.id = c.event_exercise_id
         JOIN exercise_versions pinned ON pinned.id = e.exercise_version_id
WHERE e.event_id = $1
  AND (EXISTS (SELECT 1 FROM event_activity o WHERE o.event_id = e.event_id AND o.kind = 'task_opened' AND o.subject_id = c.id)
    OR EXISTS (SELECT 1 FROM challenge_attempts a JOIN team_challenges tc ON tc.id = a.team_challenge_id WHERE a.event_id = e.event_id AND tc.event_challenge_id = c.id)
    OR EXISTS (SELECT 1 FROM fair_play_case_facts f JOIN fair_play_cases fc ON fc.id = f.case_id WHERE fc.event_id = e.event_id AND f.challenge_id = c.id)
    OR EXISTS (SELECT 1 FROM fair_play_reports r WHERE r.event_id = e.event_id AND r.challenge_id = c.id AND (r.kind = 'appeal' OR r.case_id IS NOT NULL OR r.opened_case_id IS NOT NULL)))
ORDER BY e.id, c.order_index
LIMIT 2000;

-- name: FairPlayTeamsStandTogether :one
-- Whether two teams of the event are named together by a case, or by a report a juror may read (an appeal, or a report a case is tied
-- to) together with a team of that case: the only pairs whose timeline a juror who is no organiser reads.
SELECT (EXISTS (SELECT 1
                FROM fair_play_cases c
                         JOIN fair_play_case_teams x ON x.case_id = c.id AND x.team_id = sqlc.arg(team_a)::uuid
                         JOIN fair_play_case_teams y ON y.case_id = c.id AND y.team_id = sqlc.arg(team_b)::uuid
                WHERE c.event_id = sqlc.arg(event_id)::uuid AND c.status <> 'withdrawn')
    OR EXISTS (SELECT 1
               FROM fair_play_reports r
                        JOIN fair_play_cases c ON c.id = COALESCE(r.case_id, r.opened_case_id) AND c.event_id = r.event_id AND c.status <> 'withdrawn'
                        JOIN fair_play_case_teams y ON y.case_id = c.id
               WHERE r.event_id = sqlc.arg(event_id)::uuid
                 AND ((r.team_id = sqlc.arg(team_a)::uuid AND y.team_id = sqlc.arg(team_b)::uuid)
                   OR (r.team_id = sqlc.arg(team_b)::uuid AND y.team_id = sqlc.arg(team_a)::uuid))))::boolean AS together;
