-- Event analytics "Teams" (docs/EVENT-ANALYTICS.md §6.4): who is stuck or has given up. Only the competing teams
-- count (event_team_visible: not hidden, not the moderators team, admitted); the table also lists a hidden team (the
-- organisers' one too) that has done something, marked as hidden. The tasks are those of the "Tasks"
-- report: published, of a module that is not removed or closed.

-- name: ListEventAnalyticsTeamStats :many
-- One row per competing team and per hidden team that has done something; a NULL team_id lists them all. tasks is the number of tasks of the event.
WITH teams AS (
    SELECT t.id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name, t.hidden
    FROM event_teams t
    WHERE t.event_id = sqlc.arg(event_id)
      AND (sqlc.narg(team_id)::uuid IS NULL OR t.id = sqlc.narg(team_id)::uuid)
      AND (event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
        OR (t.hidden AND (EXISTS (SELECT 1 FROM effective_challenge_attempts a WHERE a.event_id = t.event_id AND a.event_team_id = t.id)
            OR EXISTS (SELECT 1 FROM event_activity o WHERE o.event_id = t.event_id AND o.team_id = t.id AND o.kind IN ('task_opened', 'attachment_downloaded'))
            OR EXISTS (SELECT 1 FROM team_challenge_hint_unlocks h WHERE h.event_id = t.event_id AND h.event_team_id = t.id))))
), challenges AS (
    SELECT ec.id
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
    WHERE ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
), solves AS (
    SELECT tc.event_team_id AS team_id, count(*) AS solved
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    JOIN challenges c ON c.id = tc.event_challenge_id
    WHERE tc.event_id = sqlc.arg(event_id)
    GROUP BY tc.event_team_id
), wrong AS (
    SELECT a.event_team_id AS team_id, count(*) AS wrong
    FROM effective_challenge_attempts a
    JOIN team_challenges tc ON tc.id = a.team_challenge_id
    JOIN challenges c ON c.id = tc.event_challenge_id
    WHERE a.event_id = sqlc.arg(event_id) AND a.judged_wrong
    GROUP BY a.event_team_id
), hints AS (
    SELECT h.event_team_id AS team_id, count(*) AS hints
    FROM team_challenge_hint_unlocks h
    JOIN challenges c ON c.id = h.event_challenge_id
    WHERE h.event_id = sqlc.arg(event_id)
    GROUP BY h.event_team_id
)
SELECT teams.id                             AS team_id,
       teams.name                           AS team_name,
       teams.hidden                         AS hidden,
       COALESCE(solves.solved, 0)::bigint   AS solved,
       (SELECT count(*) FROM challenges)::bigint AS tasks,
       COALESCE(wrong.wrong, 0)::bigint     AS wrong,
       COALESCE(hints.hints, 0)::bigint     AS hints,
       -- the latest answer, task opening, file download or opened hint; the epoch means none
       GREATEST(
           COALESCE((SELECT max(a.received_at) FROM effective_challenge_attempts a
                     WHERE a.event_id = sqlc.arg(event_id) AND a.event_team_id = teams.id), 'epoch'::timestamptz),
           COALESCE((SELECT max(o.at) FROM event_activity o
                     WHERE o.event_id = sqlc.arg(event_id) AND o.team_id = teams.id AND o.kind IN ('task_opened', 'attachment_downloaded')), 'epoch'::timestamptz),
           COALESCE((SELECT max(h.unlocked_at) FROM team_challenge_hint_unlocks h
                     WHERE h.event_id = sqlc.arg(event_id) AND h.event_team_id = teams.id), 'epoch'::timestamptz))::timestamptz AS last_action_at
FROM teams
LEFT JOIN solves ON solves.team_id = teams.id
LEFT JOIN wrong ON wrong.team_id = teams.id
LEFT JOIN hints ON hints.team_id = teams.id
ORDER BY teams.name, teams.id;

-- name: ListEventAnalyticsTeamTasks :many
-- Every task of the event in board order with how one team stands on it.
SELECT ec.id                                      AS challenge_id,
       COALESCE(ec.snapshot ->> 'name', '')::text AS name,
       ee.id                                      AS module_id,
       pinned.name::text                          AS module_name,
       COALESCE(solved.solved_at, 'epoch'::timestamptz)::timestamptz AS solved_at,
       COALESCE(wrong.wrong, 0)::bigint           AS wrong,
       COALESCE(wrong.last_at, 'epoch'::timestamptz)::timestamptz    AS last_wrong_at
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
LEFT JOIN LATERAL (
    SELECT min(s.solved_at)::timestamptz AS solved_at
    FROM team_challenges tc
    JOIN team_challenge_solves s ON s.team_challenge_id = tc.id
    WHERE tc.event_team_id = sqlc.arg(team_id) AND tc.event_challenge_id = ec.id
) solved ON true
LEFT JOIN LATERAL (
    SELECT count(*) AS wrong, max(a.received_at)::timestamptz AS last_at
    FROM team_challenges tc
    JOIN effective_challenge_attempts a ON a.team_challenge_id = tc.id AND a.judged_wrong
    WHERE tc.event_team_id = sqlc.arg(team_id) AND tc.event_challenge_id = ec.id
) wrong ON true
WHERE ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
ORDER BY ee.sort_order, ee.created_at, ee.id, ec.order_index, ec.id;

-- name: ListEventAnalyticsTeamMembers :many
-- The members of one team by their public names, with the tasks each of them solved (the author of the earliest
-- correct attempt), in board order.
SELECT p.user_id,
       COALESCE(event_participant_public_name(p.event_id, p.user_id), '')::text AS name,
       COALESCE((SELECT array_agg(COALESCE(ec.snapshot ->> 'name', '') ORDER BY ee.sort_order, ee.created_at, ee.id, ec.order_index, ec.id)
                 FROM team_challenge_solves s
                 JOIN team_challenges tc ON tc.id = s.team_challenge_id AND tc.event_team_id = sqlc.arg(team_id)
                 JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.published AND ec.task_type <> 6
                 JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2 AND ee.open_mode <> 4
                 WHERE (SELECT a.user_id FROM effective_challenge_attempts a
                        WHERE a.team_challenge_id = tc.id AND a.effective_correct
                        ORDER BY a.received_at LIMIT 1) = p.user_id), '{}')::text[] AS solved
FROM event_participants p
WHERE p.event_id = sqlc.arg(event_id) AND p.team_id = sqlc.arg(team_id)::uuid AND p.status = 2
ORDER BY 2, 1;

-- name: ListEventAnalyticsTeamActions :many
-- The latest things one team did: solves, wrong answers, opened hints and first openings of a task. No answer texts.
WITH challenges AS (
    SELECT ec.id, COALESCE(ec.snapshot ->> 'name', '')::text AS name
    FROM event_challenges ec
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.event_id = sqlc.arg(event_id) AND ee.status <> 2
    WHERE ec.published AND ee.open_mode <> 4 AND ec.task_type <> 6
), actions AS (
    SELECT 'solved'::text AS kind, tc.event_challenge_id AS challenge_id, s.solved_at AS at
    FROM team_challenge_solves s
    JOIN team_challenges tc ON tc.id = s.team_challenge_id
    WHERE tc.event_team_id = sqlc.arg(team_id)
    UNION ALL
    SELECT 'wrong'::text, tc.event_challenge_id, a.received_at
    FROM effective_challenge_attempts a
    JOIN team_challenges tc ON tc.id = a.team_challenge_id
    WHERE a.event_id = sqlc.arg(event_id) AND a.event_team_id = sqlc.arg(team_id) AND a.judged_wrong
    UNION ALL
    SELECT 'hint'::text, h.event_challenge_id, h.unlocked_at
    FROM team_challenge_hint_unlocks h
    WHERE h.event_id = sqlc.arg(event_id) AND h.event_team_id = sqlc.arg(team_id)
    UNION ALL
    SELECT 'opened'::text, o.subject_id, min(o.at)
    FROM event_activity o
    WHERE o.event_id = sqlc.arg(event_id) AND o.team_id = sqlc.arg(team_id)
      AND o.kind = 'task_opened' AND o.subject_id IS NOT NULL
    GROUP BY o.subject_id
)
SELECT actions.kind::text AS kind, challenges.id AS challenge_id, challenges.name AS challenge_name, actions.at::timestamptz AS at
FROM actions
JOIN challenges ON challenges.id = actions.challenge_id
ORDER BY actions.at DESC, challenges.name, actions.kind
LIMIT sqlc.arg(row_limit);
