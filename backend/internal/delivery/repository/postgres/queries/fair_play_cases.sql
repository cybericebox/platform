-- Fair play cases (migration 0276). The raw facts the two rules read; hidden teams and the moderators team are never
-- counted (event_team_visible). A value the rules compare never leaves SQL as an address; answers are cut to 200 characters.

-- name: ListFairPlayCaseEventsToScan :many
-- A running event whose attempts changed since its last scan, and a finished event once more after its end (until not_before).
SELECT e.id,
       (LEAST(e.manual_finished_at, e.finish_at) IS NOT NULL
           AND LEAST(e.manual_finished_at, e.finish_at) <= sqlc.arg(now)::timestamptz)::boolean AS finished
FROM events e
         LEFT JOIN fair_play_case_scans s ON s.event_id = e.id
WHERE e.lifecycle_configured
  AND e.start_at <= sqlc.arg(now)::timestamptz
  AND (
    (LEAST(e.manual_finished_at, e.finish_at) IS NULL OR LEAST(e.manual_finished_at, e.finish_at) > sqlc.arg(now)::timestamptz)
        AND (s.event_id IS NULL OR EXISTS (SELECT 1
                                           FROM challenge_attempts a
                                           WHERE a.event_id = e.id AND a.received_at >= s.scanned_at - interval '1 minute'))
    OR (LEAST(e.manual_finished_at, e.finish_at) <= sqlc.arg(now)::timestamptz
        AND LEAST(e.manual_finished_at, e.finish_at) > sqlc.arg(not_before)::timestamptz
        AND NOT COALESCE(s.finished_scanned, false))
    )
ORDER BY s.scanned_at ASC NULLS FIRST, e.start_at DESC, e.id
LIMIT sqlc.arg(row_limit);

-- name: MarkFairPlayCaseScanned :exec
INSERT INTO fair_play_case_scans (event_id, scanned_at, finished_scanned)
VALUES (sqlc.arg(event_id), sqlc.arg(scanned_at), sqlc.arg(finished_scanned))
ON CONFLICT (event_id) DO UPDATE
    SET scanned_at       = EXCLUDED.scanned_at,
        finished_scanned = EXCLUDED.finished_scanned;

-- name: ListFairPlayForeignFlagHits :many
-- Submissions equal to the expected flag of ANOTHER team's task, where the value is not one of the submitting team's own
-- flags and no other team task holds it (a flag shared by all is skipped). What the pinned flag of the owner's task is made of
-- (version, variant, task) comes with the row, so the Go rule can tell a flag no one can guess from a short template.
SELECT a.id                       AS attempt_id,
       a.event_team_id            AS team_id,
       a.received_at              AS at,
       tc.event_challenge_id      AS challenge_id,
       owner.event_team_id        AS owner_team_id,
       owner.event_challenge_id   AS owner_challenge_id,
       oc.task_id                 AS owner_task_id,
       oee.exercise_version_id    AS owner_version_id,
       owner.variant_index        AS owner_variant_index
FROM effective_challenge_attempts a
JOIN event_teams t ON t.id = a.event_team_id
    AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
JOIN team_challenges tc ON tc.id = a.team_challenge_id
JOIN team_challenges owner ON owner.event_id = a.event_id
    AND owner.expected_flag = btrim(a.answer)
    AND owner.event_team_id <> a.event_team_id
JOIN event_teams ot ON ot.id = owner.event_team_id
    AND event_team_visible(ot.hidden, ot.moderators, ot.event_id, ot.individual, ot.admitted_manually, ot.admission_locked, ot.member_count)
JOIN event_challenges oc ON oc.id = owner.event_challenge_id
JOIN event_exercises oee ON oee.id = oc.event_exercise_id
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

-- name: ListFairPlaySharedWrongAnswers :many
-- Wrong values (normalised: trimmed, lower case, 200 characters) that exactly two or three teams sent to one task. A value
-- many teams sent is a common mistake and is not returned at all.
WITH wrong AS (SELECT a.event_team_id                      AS team_id,
                      tc.event_challenge_id                AS challenge_id,
                      left(lower(btrim(a.answer)), 200)    AS value,
                      min(a.received_at)                   AS first_at
               FROM effective_challenge_attempts a
               JOIN event_teams t ON t.id = a.event_team_id
                   AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
               JOIN team_challenges tc ON tc.id = a.team_challenge_id
               JOIN event_challenges ec ON ec.id = tc.event_challenge_id AND ec.task_type NOT IN (3, 4, 5)
               WHERE a.event_id = sqlc.arg(event_id)
                 AND a.judged_wrong AND NOT a.automatic_correct
                 AND btrim(a.answer) <> ''
               GROUP BY a.event_team_id, tc.event_challenge_id, left(lower(btrim(a.answer)), 200)),
     shared AS (SELECT challenge_id, value
                FROM wrong
                GROUP BY challenge_id, value
                HAVING count(*) BETWEEN 2 AND 3)
SELECT w.team_id::uuid AS team_id, w.challenge_id::uuid AS challenge_id, w.value::text AS value, w.first_at::timestamptz AS first_at
FROM wrong w
JOIN shared s ON s.challenge_id = w.challenge_id AND s.value = w.value
ORDER BY w.challenge_id, w.value, w.first_at;

-- name: GetLatestFairPlayCaseByKey :one
-- The latest case of one key and the facts every decided case of that key already covers.
SELECT c.id, c.status, c.sequence,
       COALESCE((SELECT array_agg(DISTINCT f.fact_key)
                 FROM fair_play_cases d
                          JOIN fair_play_case_facts f ON f.case_id = d.id
                 WHERE d.event_id = c.event_id AND d.rule = c.rule AND d.case_key = c.case_key AND d.status = 'decided'),
                '{}'::text[])::text[] AS decided_fact_keys
FROM fair_play_cases c
WHERE c.event_id = sqlc.arg(event_id) AND c.rule = sqlc.arg(rule) AND c.case_key = sqlc.arg(case_key)
ORDER BY c.sequence DESC
LIMIT 1;

-- name: CreateFairPlayCase :exec
INSERT INTO fair_play_cases (id, event_id, rule, level, case_key, sequence, previous_case_id, opened_at, updated_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(rule), sqlc.arg(level), sqlc.arg(case_key), sqlc.arg(sequence),
        sqlc.arg(previous_case_id), sqlc.arg(now), sqlc.arg(now));

-- name: RefreshFairPlayCase :exec
-- An open case is refreshed; a withdrawn one whose facts came back is open again. A decided case is never touched.
UPDATE fair_play_cases
SET level = sqlc.arg(level), updated_at = sqlc.arg(now), status = 'open', texts_erased_at = NULL
WHERE id = sqlc.arg(id) AND status IN ('open', 'withdrawn');

-- name: WithdrawFairPlayCases :execrows
-- Closes the open cases of the engine (the rules in rules) whose key the pass no longer found: no decision, no message.
UPDATE fair_play_cases
SET status = 'withdrawn', updated_at = sqlc.arg(now)
WHERE event_id = sqlc.arg(event_id)
  AND status = 'open'
  AND rule = ANY (sqlc.arg(rules)::text[])
  AND NOT (case_key = ANY (sqlc.arg(keys)::text[]));

-- name: DeleteFairPlayCaseFacts :exec
DELETE FROM fair_play_case_facts WHERE case_id = sqlc.arg(case_id);

-- name: CreateFairPlayCaseFact :exec
INSERT INTO fair_play_case_facts (id, case_id, kind, fact_key, challenge_id, at, payload)
VALUES (sqlc.arg(id), sqlc.arg(case_id), sqlc.arg(kind), sqlc.arg(fact_key), sqlc.arg(challenge_id), sqlc.arg(at), sqlc.arg(payload));

-- name: AddFairPlayCaseTeam :exec
INSERT INTO fair_play_case_teams (case_id, team_id, role)
VALUES (sqlc.arg(case_id), sqlc.arg(team_id), sqlc.arg(role))
ON CONFLICT (case_id, team_id) DO NOTHING;

-- name: ListFairPlayCases :many
SELECT c.id, c.rule, c.level, c.status, c.sequence, c.previous_case_id, c.opened_at, c.updated_at, c.outcome, c.decided_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ct.team_id, 'role', ct.role,
                                                     'name', event_team_public_name(t.individual, t.event_id, t.captain_id, t.name))
                                 ORDER BY ct.role DESC, ct.team_id)
                 FROM fair_play_case_teams ct
                          JOIN event_teams t ON t.id = ct.team_id
                 WHERE ct.case_id = c.id), '[]'::jsonb)::jsonb AS teams,
       (SELECT count(*) FROM fair_play_case_facts f WHERE f.case_id = c.id)::int AS fact_count
FROM fair_play_cases c
WHERE c.event_id = sqlc.arg(event_id)
  AND ((sqlc.arg(status)::text = '' AND c.status <> 'withdrawn') OR c.status = sqlc.arg(status)::text)
  AND (sqlc.arg(rule)::text = '' OR c.rule = sqlc.arg(rule)::text)
  AND (sqlc.arg(team_id)::uuid = '00000000-0000-0000-0000-000000000000'::uuid
    OR EXISTS (SELECT 1 FROM fair_play_case_teams x WHERE x.case_id = c.id AND x.team_id = sqlc.arg(team_id)::uuid))
ORDER BY (c.status = 'open') DESC, (c.level = 'strong') DESC, c.updated_at DESC, c.id
LIMIT sqlc.arg(row_limit);

-- name: GetFairPlayCase :one
SELECT c.id, c.event_id, c.rule, c.level, c.case_key, c.status, c.sequence, c.previous_case_id, c.opened_at, c.updated_at, c.outcome, c.outcome_reason,
       c.decided_by, c.decided_at, c.team_message, c.team_notified_at, c.texts_erased_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ct.team_id, 'role', ct.role,
                                                     'name', event_team_public_name(t.individual, t.event_id, t.captain_id, t.name))
                                 ORDER BY ct.role DESC, ct.team_id)
                 FROM fair_play_case_teams ct
                          JOIN event_teams t ON t.id = ct.team_id
                 WHERE ct.case_id = c.id), '[]'::jsonb)::jsonb AS teams,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', f.kind, 'challenge_id', f.challenge_id, 'at', f.at, 'payload', f.payload)
                                 ORDER BY f.at, f.id)
                 FROM fair_play_case_facts f
                 WHERE f.case_id = c.id), '[]'::jsonb)::jsonb AS facts,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', d.kind, 'outcome', d.outcome, 'reason', d.reason, 'decided_by', d.decided_by,
                                                     'decided_at', d.decided_at)
                                 ORDER BY d.decided_at, d.id)
                 FROM fair_play_case_decisions d
                 WHERE d.case_id = c.id), '[]'::jsonb)::jsonb AS decisions
FROM fair_play_cases c
WHERE c.id = sqlc.arg(id) AND c.event_id = sqlc.arg(event_id);

-- name: DecideFairPlayCase :one
-- Only an open case is decided; no row when it is not.
UPDATE fair_play_cases
SET status         = 'decided',
    outcome        = sqlc.arg(outcome),
    outcome_reason = sqlc.arg(reason),
    decided_by     = sqlc.arg(decided_by),
    decided_at     = sqlc.arg(now),
    updated_at     = sqlc.arg(now),
    team_message   = sqlc.arg(team_message)
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND status = 'open'
RETURNING id;

-- name: ListFairPlayCaseTeamIDs :many
SELECT team_id, role FROM fair_play_case_teams WHERE case_id = sqlc.arg(case_id) ORDER BY role DESC, team_id;

-- name: ListFairPlayTimeline :many
-- The solves and wrong-answer counts of two teams side by side, per task: what the page of a case (or any two teams a person
-- chose) shows. Computed on the open of the page; nothing is kept.
SELECT tc.event_team_id::uuid                                        AS team_id,
       tc.event_challenge_id::uuid                                   AS challenge_id,
       COALESCE(c.snapshot ->> 'name', '')::text                     AS challenge_name,
       s.solved_at::timestamptz                                      AS solved_at,
       (SELECT count(*) FROM effective_challenge_attempts a
        WHERE a.team_challenge_id = tc.id AND a.judged_wrong)::int AS wrong_attempts
FROM team_challenges tc
JOIN team_challenge_solves s ON s.team_challenge_id = tc.id
LEFT JOIN event_challenges c ON c.id = tc.event_challenge_id
WHERE tc.event_id = sqlc.arg(event_id)
  AND tc.event_team_id = ANY (sqlc.arg(team_ids)::uuid[])
ORDER BY tc.event_challenge_id, s.solved_at;

-- name: CreateFairPlayDecision :exec
INSERT INTO fair_play_case_decisions (id, case_id, kind, outcome, reason, decided_by, decided_at, team_message,
                                      annul_team_id, annul_challenge_id, annulled_attempts, target_team_id, target_user_id, restore, notify_team_ids)
VALUES (sqlc.arg(id), sqlc.arg(case_id), sqlc.arg(kind), sqlc.arg(outcome), sqlc.arg(reason), sqlc.arg(decided_by),
        sqlc.arg(decided_at), sqlc.arg(team_message), sqlc.arg(annul_team_id), sqlc.arg(annul_challenge_id), sqlc.arg(annulled_attempts)::uuid[],
        sqlc.arg(target_team_id), sqlc.arg(target_user_id), sqlc.arg(restore)::jsonb, sqlc.arg(notify_team_ids)::uuid[]);

-- name: ReviseFairPlayCase :one
-- A decided case takes a new decision over the old one (the old one stays in fair_play_case_decisions).
UPDATE fair_play_cases
SET outcome        = sqlc.arg(outcome),
    outcome_reason = sqlc.arg(reason),
    decided_by     = sqlc.arg(decided_by),
    decided_at     = sqlc.arg(now),
    updated_at     = sqlc.arg(now),
    team_message   = sqlc.arg(team_message),
    team_notified_at = NULL,
    texts_erased_at = NULL
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND status = 'decided'
RETURNING id;
