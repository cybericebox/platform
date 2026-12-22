-- Run pulse (organisers' "Now" page): the figures of a running event, read together and shared by every organiser.
-- Only the competing teams count (event_team_visible, the same rule as the analytics; see event_analytics.sql).

-- name: ListRunPulseTeams :many
-- One row per counted team: the last sign of life, the last solve, the moment its counting starts (the latest opening of
-- a part that runs for it; the start of the event for a task without a part) and the wrong attempts since the later of
-- that moment and the last solve. has_unsolved: the team has an open task it has not solved; a team without one, a
-- team outside every running part and the break between parts have nothing to be stuck on.
WITH ev AS (
    SELECT e.id, e.start_at, e.start_mode, e.started_at, e.finish_at, e.manual_finished_at FROM events e WHERE e.id = sqlc.arg(event_id)
), open_tasks AS (
    -- The published tasks that are open for the teams of their part now: the part runs (the event itself for a task
    -- without a part), the task's own time or button has come and its own end has not.
    SELECT ec.id AS challenge_id, ec.order_index, ee.id AS exercise_id, ee.stage_id,
           COALESCE(ec.snapshot ->> 'name', '')::text AS name,
           base.opens_at AS part_open_at,
           CASE ee.open_mode
               WHEN 1 THEN GREATEST(base.opens_at, ee.open_at)
               WHEN 3 THEN GREATEST(base.opens_at, event_exercise_opens_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds))
               WHEN 2 THEN GREATEST(base.opens_at, ee.opened_at)
               ELSE base.opens_at
           END AS at
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
    CROSS JOIN LATERAL (
        SELECT CASE WHEN ee.stage_id IS NULL
                    THEN (SELECT ev.start_at FROM ev
                          WHERE event_started(ev.start_at, ev.start_mode, ev.started_at, sqlc.arg(as_of)::timestamptz)
                            AND ev.manual_finished_at IS NULL
                            AND (ev.finish_at IS NULL OR ev.finish_at > sqlc.arg(as_of)::timestamptz))
                    ELSE (SELECT s.opens_at FROM event_stages s
                          WHERE s.id = ee.stage_id
                            AND event_part_phase(s.opens_at, s.closes_at, s.start_mode, s.started_at, sqlc.arg(as_of)::timestamptz) = 1)
               END AS opens_at
    ) base
    WHERE ec.published AND ec.task_type <> 6 AND base.opens_at IS NOT NULL
      AND ee.open_mode <> 4
      AND COALESCE(event_exercise_closes_at(ee.close_at, ee.close_after_seconds,
              event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at))
          > sqlc.arg(as_of)::timestamptz, true)
), teams AS (
    SELECT t.id,
           event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name
    FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
), team_open AS (
    SELECT teams.id AS team_id, ot.challenge_id, ot.part_open_at
    FROM teams
    JOIN open_tasks ot ON ot.at <= sqlc.arg(as_of)::timestamptz AND event_stage_includes(ot.stage_id, teams.id)
), last_solve AS (
    SELECT tc.event_team_id AS team_id, max(s.solved_at) AS at
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    WHERE tc.event_id = sqlc.arg(event_id) AND s.solved_at <= sqlc.arg(as_of)::timestamptz
    GROUP BY tc.event_team_id
), counting AS (
    SELECT teams.id AS team_id,
           (SELECT max(o.part_open_at) FROM team_open o WHERE o.team_id = teams.id) AS since,
           EXISTS (SELECT 1 FROM team_open o
                   WHERE o.team_id = teams.id
                     AND NOT EXISTS (SELECT 1 FROM team_challenges tc JOIN team_challenge_solves s ON s.team_challenge_id = tc.id
                                     WHERE tc.event_team_id = teams.id AND tc.event_challenge_id = o.challenge_id
                                       AND s.solved_at <= sqlc.arg(as_of)::timestamptz)) AS has_unsolved
    FROM teams
)
SELECT teams.id AS team_id,
       teams.name AS team_name,
       COALESCE(last_solve.at, 'epoch'::timestamptz)::timestamptz AS last_solve_at,
       COALESCE(counting.since, 'epoch'::timestamptz)::timestamptz AS counting_since,
       counting.has_unsolved::boolean AS has_unsolved,
       (SELECT count(*) FROM effective_challenge_attempts a
        WHERE a.event_id = sqlc.arg(event_id) AND a.event_team_id = teams.id AND a.judged_wrong
          AND a.received_at > GREATEST(COALESCE(last_solve.at, 'epoch'::timestamptz), COALESCE(counting.since, 'epoch'::timestamptz))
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
        ) x), 'epoch'::timestamptz)::timestamptz AS last_activity_at
FROM teams
JOIN counting ON counting.team_id = teams.id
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
JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.published AND ec.task_type NOT IN (3, 4, 5)
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
WHERE a.event_id = sqlc.arg(event_id)
  AND a.judged_wrong AND NOT a.automatic_correct
  AND a.received_at <= sqlc.arg(as_of)::timestamptz
GROUP BY ec.id, ec.snapshot ->> 'name', lower(btrim(left(a.answer, 200)))
HAVING count(DISTINCT a.event_team_id) >= sqlc.arg(min_teams)::bigint
ORDER BY count(DISTINCT a.event_team_id) DESC, count(*) DESC, ec.id
LIMIT sqlc.arg(row_limit);

-- name: ListRunPulseUnopened :many
-- Published tasks that have been open for the teams of a running part for at least min_minutes and that no counted
-- team has opened or tried. A task of a closed part, or of the break between parts, is not listed; a task behind
-- another one ("after") is left out, nobody can reach it by itself.
WITH ev AS (
    SELECT e.id, e.start_at, e.start_mode, e.started_at, e.finish_at, e.manual_finished_at FROM events e WHERE e.id = sqlc.arg(event_id)
), open_tasks AS (
    -- The published tasks that are open for the teams of their part now: the part runs (the event itself for a task
    -- without a part), the task's own time or button has come and its own end has not.
    SELECT ec.id AS challenge_id, ec.order_index, ee.id AS exercise_id, ee.stage_id,
           COALESCE(ec.snapshot ->> 'name', '')::text AS name,
           base.opens_at AS part_open_at,
           CASE ee.open_mode
               WHEN 1 THEN GREATEST(base.opens_at, ee.open_at)
               WHEN 3 THEN GREATEST(base.opens_at, event_exercise_opens_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds))
               WHEN 2 THEN GREATEST(base.opens_at, ee.opened_at)
               ELSE base.opens_at
           END AS at
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
    CROSS JOIN LATERAL (
        SELECT CASE WHEN ee.stage_id IS NULL
                    THEN (SELECT ev.start_at FROM ev
                          WHERE event_started(ev.start_at, ev.start_mode, ev.started_at, sqlc.arg(as_of)::timestamptz)
                            AND ev.manual_finished_at IS NULL
                            AND (ev.finish_at IS NULL OR ev.finish_at > sqlc.arg(as_of)::timestamptz))
                    ELSE (SELECT s.opens_at FROM event_stages s
                          WHERE s.id = ee.stage_id
                            AND event_part_phase(s.opens_at, s.closes_at, s.start_mode, s.started_at, sqlc.arg(as_of)::timestamptz) = 1)
               END AS opens_at
    ) base
    WHERE ec.published AND ec.task_type <> 6 AND base.opens_at IS NOT NULL
      AND ee.open_mode <> 4
      AND COALESCE(event_exercise_closes_at(ee.close_at, ee.close_after_seconds,
              event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at))
          > sqlc.arg(as_of)::timestamptz, true)
), teams AS (
    SELECT t.id
    FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
)
SELECT ot.challenge_id,
       ot.name,
       floor(extract(epoch FROM (sqlc.arg(as_of)::timestamptz - ot.at)) / 60)::bigint AS opened_for_minutes
FROM open_tasks ot
WHERE ot.at IS NOT NULL
  AND ot.at <= sqlc.arg(as_of)::timestamptz - make_interval(mins => sqlc.arg(min_minutes)::int)
  AND NOT EXISTS (SELECT 1 FROM event_exercise_after af
                           JOIN event_exercises earlier ON earlier.id = af.after_id AND earlier.status <> 2
                  WHERE af.event_exercise_id = ot.exercise_id)
  AND NOT EXISTS (SELECT 1 FROM event_activity o JOIN teams ON teams.id = o.team_id
                  WHERE o.event_id = sqlc.arg(event_id) AND o.kind = 'task_opened' AND o.subject_id = ot.challenge_id)
  AND NOT EXISTS (SELECT 1 FROM effective_challenge_attempts a JOIN teams ON teams.id = a.event_team_id
                  JOIN team_challenges tc ON tc.id = a.team_challenge_id
                  WHERE a.event_id = sqlc.arg(event_id) AND tc.event_challenge_id = ot.challenge_id)
ORDER BY ot.at, ot.order_index, ot.challenge_id;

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
