-- Event analytics, "Integrity" (docs/EVENT-ANALYTICS.md §6.6, docs/ANTI-CHEAT.md).
-- The raw facts the per-solve signals in eventAnalyticsModel read. No IP or
-- user agent is kept anywhere (§9.3). Hidden teams and the moderators team are
-- never counted (event_team_visible). Answers are cut to 200 characters.
-- 'epoch' stands for «no such moment».

-- name: ListEventIntegritySolves :many
-- One row per solve with the access evidence of the solving team: its first
-- open of the task, first attachment download and first hint unlock.
SELECT tc.id                                                                        AS team_challenge_id,
       tc.event_team_id                                                             AS team_id,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name,
       tc.event_challenge_id                                                        AS challenge_id,
       COALESCE(c.snapshot ->> 'name', '')::text                                    AS challenge_name,
       ee.exercise_id                                                               AS exercise_id,
       c.task_id                                                                    AS task_id,
       COALESCE(c.snapshot ->> 'difficulty', '')::text                              AS level,
       s.solved_at,
       EXISTS (SELECT 1
               FROM lab_bindings lb
               WHERE lb.event_team_id = tc.event_team_id
                 AND lb.event_challenge_id = tc.event_challenge_id)::boolean            AS has_lab,
       -- the access paths the task text offers: VPN addresses, a proxy link
       task_offers_vpn_access(c.snapshot, ev.variants, c.task_id)::boolean                                                                AS vpn_access,
       jsonb_path_exists(c.snapshot, '$.placeholders[*] ? (@.kind == "external.link")')::boolean                                         AS proxy_access,
       COALESCE((SELECT min(o.at)
                 FROM event_activity o
                 WHERE o.event_id = tc.event_id AND o.kind = 'task_opened'
                   AND o.subject_id = tc.event_challenge_id AND o.team_id = tc.event_team_id),
                'epoch'::timestamptz)::timestamptz                                  AS first_open_at,
       COALESCE((SELECT min(o.at)
                 FROM event_activity o
                 WHERE o.event_id = tc.event_id AND o.kind = 'attachment_downloaded'
                   AND o.subject_id = tc.event_challenge_id AND o.team_id = tc.event_team_id),
                'epoch'::timestamptz)::timestamptz                                  AS first_download_at,
       COALESCE((SELECT min(h.unlocked_at)
                 FROM team_challenge_hint_unlocks h
                 WHERE h.team_challenge_id = tc.id),
                'epoch'::timestamptz)::timestamptz                                  AS first_hint_at
FROM team_challenge_solves s
JOIN team_challenges tc ON tc.id = s.team_challenge_id
JOIN event_teams t ON t.id = tc.event_team_id
    AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
JOIN event_challenges c ON c.id = tc.event_challenge_id
JOIN event_exercises ee ON ee.id = c.event_exercise_id
LEFT JOIN exercise_versions ev ON ev.id = ee.exercise_version_id
WHERE tc.event_id = sqlc.arg(event_id)
ORDER BY s.solved_at, tc.id;

-- name: ListEventIntegrityCrossFlags :many
-- Submissions equal to the expected flag of ANOTHER team's task (any task of the
-- event), where the value is not one of the submitting team's own flags. A
-- value held by more than one team task (a flag shared by all) is skipped, so
-- only per-team flags can raise it. The flags themselves never leave SQL.
SELECT a.team_challenge_id                                                          AS team_challenge_id,
       a.event_team_id                                                              AS team_id,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name,
       tc.event_challenge_id                                                        AS challenge_id,
       COALESCE(c.snapshot ->> 'name', '')::text                                    AS challenge_name,
       ee.exercise_id                                                               AS exercise_id,
       c.task_id                                                                    AS task_id,
       COALESCE(c.snapshot ->> 'difficulty', '')::text                              AS level,
       a.received_at                                                                AS at,
       owner.event_team_id                                                          AS owner_team_id,
       event_team_public_name(ot.individual, ot.event_id, ot.captain_id, ot.name)::text AS owner_team_name,
       owner.event_challenge_id                                                     AS owner_challenge_id,
       COALESCE(oc.snapshot ->> 'name', '')::text                                   AS owner_challenge_name
FROM effective_challenge_attempts a
JOIN event_teams t ON t.id = a.event_team_id
    AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
JOIN team_challenges tc ON tc.id = a.team_challenge_id
JOIN event_challenges c ON c.id = tc.event_challenge_id
JOIN event_exercises ee ON ee.id = c.event_exercise_id
JOIN team_challenges owner ON owner.event_id = a.event_id
    AND owner.expected_flag = btrim(a.answer)
    AND owner.event_team_id <> a.event_team_id
JOIN event_teams ot ON ot.id = owner.event_team_id
JOIN event_challenges oc ON oc.id = owner.event_challenge_id
WHERE a.event_id = sqlc.arg(event_id)
  AND (SELECT count(*)
       FROM team_challenges u
       WHERE u.event_id = a.event_id AND u.expected_flag = owner.expected_flag) = 1
  AND NOT EXISTS (SELECT 1
                  FROM team_challenges own
                  WHERE own.event_id = a.event_id
                    AND own.event_team_id = a.event_team_id
                    AND own.expected_flag = btrim(a.answer))
ORDER BY a.received_at, a.id;

-- name: GetEventIntegrityCollectorStart :one
-- The first task open the event recorded: solves before it cannot be judged
-- by access (the collector did not exist yet). 'epoch' = none recorded.
SELECT COALESCE(min(o.at), 'epoch'::timestamptz)::timestamptz AS first_open_at
FROM event_activity o
WHERE o.event_id = sqlc.arg(event_id)
  AND o.kind = 'task_opened';
