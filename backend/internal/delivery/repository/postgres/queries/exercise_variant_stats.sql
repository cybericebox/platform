-- name: ListExerciseVariantMarks :many
-- The grow-only marks of every version of the exercise, one row per team and fact: a variant issued (task_id is the
-- nil uuid) or a subtask of it solved. Hidden teams and the moderators team are left out. visible says whether the
-- caller may see the results of the team's event; the team of a deleted event is visible only with all_events.
SELECT m.exercise_version_id, m.variant_id, m.event_team_id, m.task_id,
       (sqlc.arg(all_events)::boolean
           OR COALESCE(t.event_id = ANY (sqlc.arg(visible_events)::uuid[]), false))::boolean AS visible
FROM (SELECT i.event_team_id, i.exercise_version_id, i.variant_id,
             '00000000-0000-0000-0000-000000000000'::uuid AS task_id
      FROM exercise_variant_issue_marks i
      UNION ALL
      SELECT s.event_team_id, s.exercise_version_id, s.variant_id, s.task_id
      FROM exercise_variant_solve_marks s) m
         JOIN exercise_versions v ON v.id = m.exercise_version_id
         LEFT JOIN event_teams t ON t.id = m.event_team_id
WHERE v.exercise_id = sqlc.arg(exercise_id)
  AND NOT COALESCE(t.hidden OR t.moderators, false);
