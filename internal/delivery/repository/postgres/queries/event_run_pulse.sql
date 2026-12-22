-- Run pulse (organisers' "Now" page): the figures of a running event, read together and shared by every organiser.
-- Only the competing teams count (event_team_visible, the same rule as the analytics; see event_analytics.sql).

-- name: ListRunPulseTeams :many
-- One row per counted team: the last sign of life, the last solve and the wrong attempts since that solve (or since
-- the start of the event when the team has not solved anything yet).
WITH ev AS (
    SELECT e.id, e.start_at FROM events e WHERE e.id = sqlc.arg(event_id)
), teams AS (
    SELECT t.id,
           event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name
    FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
), last_solve AS (
    SELECT tc.event_team_id AS team_id, max(s.solved_at) AS at
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    WHERE tc.event_id = sqlc.arg(event_id) AND s.solved_at <= sqlc.arg(as_of)::timestamptz
    GROUP BY tc.event_team_id
)
SELECT teams.id AS team_id,
       teams.name AS team_name,
       COALESCE(last_solve.at, 'epoch'::timestamptz)::timestamptz AS last_solve_at,
       (SELECT count(*) FROM effective_challenge_attempts a
        WHERE a.event_id = sqlc.arg(event_id) AND a.event_team_id = teams.id AND NOT a.effective_correct
          AND a.received_at > COALESCE(last_solve.at, (SELECT ev.start_at FROM ev))
          AND a.received_at <= sqlc.arg(as_of)::timestamptz)::bigint AS wrong_attempts,
       COALESCE((SELECT max(x.at) FROM (
            SELECT max(a.received_at) AS at FROM effective_challenge_attempts a
            WHERE a.event_id = sqlc.arg(event_id) AND a.event_team_id = teams.id AND a.received_at <= sqlc.arg(as_of)::timestamptz
            UNION ALL
            SELECT max(o.at) FROM event_activity o
            WHERE o.event_id = sqlc.arg(event_id) AND o.team_id = teams.id
              AND o.kind IN ('task_opened', 'attachment_downloaded') AND o.at <= sqlc.arg(as_of)::timestamptz
            UNION ALL
            SELECT max(h.unlocked_at) FROM team_challenge_hint_unlocks h
            WHERE h.event_id = sqlc.arg(event_id) AND h.event_team_id = teams.id AND h.unlocked_at <= sqlc.arg(as_of)::timestamptz
            UNION ALL
            SELECT max(l.last_seen_at) FROM event_lab_touches l
            WHERE l.event_id = sqlc.arg(event_id) AND l.team_id = teams.id AND l.last_seen_at <= sqlc.arg(as_of)::timestamptz
            UNION ALL
            SELECT max(v.ended_at) FROM event_vpn_sessions v
            WHERE v.event_id = sqlc.arg(event_id) AND v.team_id = teams.id AND v.ended_at <= sqlc.arg(as_of)::timestamptz
        ) x), 'epoch'::timestamptz)::timestamptz AS last_activity_at,
       COALESCE((SELECT ev.start_at FROM ev), 'epoch'::timestamptz)::timestamptz AS event_start_at
FROM teams
LEFT JOIN last_solve ON last_solve.team_id = teams.id
ORDER BY teams.name, teams.id;

-- name: GetRunPulseSolves :one
-- The solves of the counted teams so far and the last one.
SELECT count(*)::bigint AS solves,
       COALESCE(max(s.solved_at), 'epoch'::timestamptz)::timestamptz AS last_solve_at
FROM team_challenge_solves s
JOIN team_challenges tc ON tc.id = s.team_challenge_id
JOIN event_teams t ON t.id = tc.event_team_id
WHERE tc.event_id = sqlc.arg(event_id)
  AND s.solved_at <= sqlc.arg(as_of)::timestamptz
  AND NOT t.moderators
  AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count);

-- name: ListRunPulseSameWrongAnswers :many
-- The same wrong answer given by at least min_teams counted teams to one published task (sensitive: answer text, cut
-- to 200 characters; spelling of case and outer spaces is folded).
SELECT ec.id AS challenge_id,
       COALESCE(ec.snapshot ->> 'name', '')::text AS challenge_name,
       min(left(a.answer, 200))::text AS answer,
       count(DISTINCT a.event_team_id)::bigint AS teams,
       count(*)::bigint AS attempts
FROM effective_challenge_attempts a
JOIN event_teams t ON t.id = a.event_team_id AND NOT t.moderators
    AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
JOIN team_challenges tc ON tc.id = a.team_challenge_id
JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.published
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
WHERE a.event_id = sqlc.arg(event_id)
  AND NOT a.effective_correct
  AND a.received_at <= sqlc.arg(as_of)::timestamptz
GROUP BY ec.id, ec.snapshot ->> 'name', lower(btrim(left(a.answer, 200)))
HAVING count(DISTINCT a.event_team_id) >= sqlc.arg(min_teams)::bigint
ORDER BY count(DISTINCT a.event_team_id) DESC, count(*) DESC, ec.id
LIMIT sqlc.arg(row_limit);

-- name: ListRunPulseUnopened :many
-- Published tasks that have been open for the teams for at least min_minutes and that no counted team has opened or
-- tried. The moment a task opens is the latest of its part's start (the event's own start without a part) and its own
-- time or button; a task behind another one ("after") is left out, nobody can reach it by itself.
WITH ev AS (
    SELECT e.id, e.start_at, e.start_mode, e.started_at FROM events e WHERE e.id = sqlc.arg(event_id)
), teams AS (
    SELECT t.id
    FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
), opened AS (
    SELECT ec.id AS challenge_id,
           ec.order_index,
           COALESCE(ec.snapshot ->> 'name', '')::text AS name,
           CASE WHEN ee.stage_id IS NULL
                THEN (SELECT ev.start_at FROM ev WHERE event_started(ev.start_at, ev.start_mode, ev.started_at, sqlc.arg(as_of)::timestamptz))
                ELSE (SELECT s.opens_at FROM event_stages s
                      WHERE s.id = ee.stage_id AND event_started(s.opens_at, s.start_mode, s.started_at, sqlc.arg(as_of)::timestamptz))
           END AS part_open_at,
           ee.open_mode, ee.open_at, ee.opened_at
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
    WHERE ec.published
      AND NOT EXISTS (SELECT 1 FROM event_exercise_after af WHERE af.event_exercise_id = ee.id)
), moments AS (
    SELECT opened.challenge_id, opened.order_index, opened.name,
           CASE opened.open_mode
               WHEN 1 THEN GREATEST(opened.part_open_at, opened.open_at)
               WHEN 2 THEN GREATEST(opened.part_open_at, opened.opened_at)
               ELSE opened.part_open_at
           END AS at
    FROM opened
    WHERE opened.part_open_at IS NOT NULL
)
SELECT moments.challenge_id,
       moments.name,
       floor(extract(epoch FROM (sqlc.arg(as_of)::timestamptz - moments.at)) / 60)::bigint AS opened_for_minutes
FROM moments
WHERE moments.at IS NOT NULL
  AND moments.at <= sqlc.arg(as_of)::timestamptz - make_interval(mins => sqlc.arg(min_minutes)::int)
  AND NOT EXISTS (SELECT 1 FROM event_activity o JOIN teams ON teams.id = o.team_id
                  WHERE o.event_id = sqlc.arg(event_id) AND o.kind = 'task_opened' AND o.subject_id = moments.challenge_id)
  AND NOT EXISTS (SELECT 1 FROM effective_challenge_attempts a JOIN teams ON teams.id = a.event_team_id
                  JOIN team_challenges tc ON tc.id = a.team_challenge_id
                  WHERE a.event_id = sqlc.arg(event_id) AND tc.event_challenge_id = moments.challenge_id)
ORDER BY moments.at, moments.order_index, moments.challenge_id;

-- name: ListRunPulseFailedStands :many
-- The failed machines of the counted teams: one row per failed lab (the rule of the stand list: failed, or failed and
-- being retried; a lab recreated by itself does not count yet).
SELECT lb.event_team_id AS team_id,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name,
       lb.event_challenge_id AS challenge_id,
       COALESCE(ec.snapshot ->> 'name', '')::text AS challenge_name,
       COALESCE(lb.failure_reason, '')::text AS failure_reason,
       COALESCE(lb.failed_at, 'epoch'::timestamptz)::timestamptz AS failed_at
FROM lab_bindings lb
JOIN event_teams t ON t.id = lb.event_team_id AND NOT t.moderators
    AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
JOIN event_challenges ec ON ec.id = lb.event_challenge_id
WHERE lb.event_id = sqlc.arg(event_id)
  AND ((lb.readiness = 2 AND NOT (lb.deployed_at IS NOT NULL
          AND EXISTS (SELECT 1 FROM event_lab_auto_recreate ar JOIN event_challenges pec ON pec.id = lb.event_challenge_id
                      WHERE ar.event_team_id = lb.event_team_id AND ar.event_exercise_id = pec.event_exercise_id AND ar.attempts < 3)
          AND EXISTS (SELECT 1 FROM event_team_labs plab WHERE plab.id = lb.lab_id AND plab.desired_state = 'Running'
                      AND plab.logical_closed_at IS NULL AND plab.close_reason IS DISTINCT FROM 'solved')
          AND EXISTS (SELECT 1 FROM events pev WHERE pev.id = lb.event_id AND pev.manual_finished_at IS NULL
                      AND (pev.finish_at IS NULL OR pev.finish_at > sqlc.arg(as_of)::timestamptz))))
       OR (lb.readiness = 0 AND lb.retry_attempts > 0 AND lb.deployed_at IS NULL AND COALESCE(lb.failure_reason, '') <> ''))
ORDER BY lb.failed_at NULLS LAST, team_name, lb.event_challenge_id;
