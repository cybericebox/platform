-- The front page of the organisers' panel (GET manage/overview): short reads, each shown only to who may open the page
-- it stands for.

-- name: GetEventOverviewNumbers :one
SELECT (SELECT count(*) FROM event_participants p WHERE p.event_id = sqlc.arg(event_id) AND p.status = 2)::bigint AS participants,
       (SELECT count(*) FROM event_teams t WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators AND NOT t.individual)::bigint AS teams,
       (SELECT count(*) FROM event_exercises ee WHERE ee.event_id = sqlc.arg(event_id) AND ee.status = 0)::bigint AS modules,
       (SELECT count(*) FROM event_challenges ec JOIN event_exercises ee ON ee.id = ec.event_exercise_id
        WHERE ee.event_id = sqlc.arg(event_id) AND ee.status = 0)::bigint AS tasks,
       (SELECT count(DISTINCT (g.subject_type, g.subject_id)) FROM event_access_grants g
        WHERE g.event_id = sqlc.arg(event_id) AND (g.expires_at IS NULL OR g.expires_at > now()))::bigint AS organisers,
       (SELECT count(*) FROM event_pages pg WHERE pg.event_id = sqlc.arg(event_id))::bigint AS pages,
       (SELECT count(*) FROM team_challenge_solves s
                                 JOIN team_challenges tc ON tc.id = s.team_challenge_id
                                 JOIN event_teams t ON t.id = tc.event_team_id
        WHERE tc.event_id = sqlc.arg(event_id) AND NOT t.moderators)::bigint AS solves,
       (SELECT count(*) FROM challenge_attempts a JOIN event_teams t ON t.id = a.event_team_id
        WHERE a.event_id = sqlc.arg(event_id) AND NOT t.moderators)::bigint AS answers;

-- name: ListEventOverviewHintsOff :many
-- Tasks of the active modules that have hints and do not show them; total is how many, the rows are the first few names.
SELECT COALESCE(ec.snapshot ->> 'name', '')::text AS name, count(*) OVER ()::bigint AS total
FROM event_challenges ec
         JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
  AND NOT ec.hints_enabled
  AND COALESCE(jsonb_array_length(ec.hints), 0) > 0
ORDER BY ee.sort_order, ee.id, ec.order_index
LIMIT 3;

-- name: ListEventOverviewModuleNames :many
SELECT ee.id, v.name
FROM event_exercises ee
         JOIN exercise_versions v ON v.id = ee.exercise_version_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.id = ANY (sqlc.arg(ids)::uuid[])
ORDER BY ee.sort_order, ee.created_at, ee.id;

-- name: ListEventOverviewViolations :many
-- The open cases a platform fact opened and nobody decided yet; the newest first, total is how many.
SELECT c.id, c.rule, count(*) OVER ()::bigint AS total,
       COALESCE((SELECT event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)
                 FROM fair_play_case_teams ct JOIN event_teams t ON t.id = ct.team_id
                 WHERE ct.case_id = c.id ORDER BY t.name LIMIT 1), '')::text AS team_name
FROM fair_play_cases c
WHERE c.event_id = sqlc.arg(event_id)
  AND c.status = 'open'
  AND c.rule IN ('foreign_flag', 'no_work')
ORDER BY c.opened_at DESC, c.id DESC
LIMIT 1;

-- name: ListEventOverviewIdleTeams :many
-- Teams that play and have decided nothing for longer than the limit; total is how many.
SELECT t.id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name, count(*) OVER ()::bigint AS total
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id)
  AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
  AND NOT EXISTS (SELECT 1 FROM team_challenge_solves s JOIN team_challenges tc ON tc.id = s.team_challenge_id
                  WHERE tc.event_team_id = t.id AND s.solved_at > sqlc.arg(since)::timestamptz)
ORDER BY t.name, t.id
LIMIT 3;

-- name: ListEventOverviewNewPeople :many
-- What happened to the people lately, newest first: those who became participants (by the hour), new teams, teams whose
-- members changed, new captains.
SELECT news.at::timestamptz AS at, news.kind::text AS kind, news.team_name::text AS team_name, news.number::bigint AS number
FROM (SELECT max(p.created_at) AS at, 'participants' AS kind, '' AS team_name, count(*) AS number
      FROM event_participants p
      WHERE p.event_id = sqlc.arg(event_id) AND p.status = 2
      GROUP BY date_trunc('hour', p.created_at)
      UNION ALL
      SELECT t.created_at, 'team_created', event_team_public_name(t.individual, t.event_id, t.captain_id, t.name), 1
      FROM event_teams t
      WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators AND NOT t.individual
      UNION ALL
      SELECT max(a.at), CASE WHEN a.kind = 'captain_changed' THEN 'captain_changed' ELSE 'team_changed' END,
             event_team_public_name(t.individual, t.event_id, t.captain_id, t.name), count(*)
      FROM event_activity a
               JOIN event_teams t ON t.id = a.team_id
      WHERE a.event_id = sqlc.arg(event_id) AND a.kind IN ('team_joined', 'team_left', 'captain_changed')
        AND NOT t.moderators AND NOT t.individual
      GROUP BY t.id, date_trunc('hour', a.at), CASE WHEN a.kind = 'captain_changed' THEN 'captain_changed' ELSE 'team_changed' END) news
ORDER BY news.at DESC, news.kind, news.team_name
LIMIT 5;

-- name: ListEventOverviewAnswers :many
-- The latest solves and wrong answers of the teams; wrong answers of one team on one task in one hour are one line.
SELECT done.at::timestamptz AS at, done.kind::text AS kind, done.team_name::text AS team_name, done.task_name::text AS task_name,
       done.number::bigint AS number
FROM (SELECT s.solved_at AS at, 'solve' AS kind, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name) AS team_name,
             COALESCE(ec.snapshot ->> 'name', '') AS task_name, 1::bigint AS number
      FROM team_challenge_solves s
               JOIN team_challenges tc ON tc.id = s.team_challenge_id
               JOIN event_teams t ON t.id = tc.event_team_id
               JOIN event_challenges ec ON ec.id = tc.event_challenge_id
      WHERE tc.event_id = sqlc.arg(event_id) AND NOT t.moderators
      UNION ALL
      SELECT max(a.received_at), 'wrong_answer', event_team_public_name(t.individual, t.event_id, t.captain_id, t.name),
             COALESCE(ec.snapshot ->> 'name', ''), count(*)
      FROM challenge_attempts a
               JOIN event_teams t ON t.id = a.event_team_id
               JOIN team_challenges tc ON tc.id = a.team_challenge_id
               JOIN event_challenges ec ON ec.id = tc.event_challenge_id
      WHERE a.event_id = sqlc.arg(event_id) AND NOT a.correct AND NOT t.moderators
      GROUP BY t.id, ec.id, date_trunc('hour', a.received_at)) done
ORDER BY done.at DESC, done.team_name, done.task_name
LIMIT 5;
