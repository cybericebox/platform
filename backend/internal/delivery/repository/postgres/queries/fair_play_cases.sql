-- Fair play cases (migration 0276). The raw facts the two rules read; hidden teams and the moderators team are never
-- counted (event_team_visible). A value the rules compare never leaves SQL as an address; answers are cut to 200 characters.

-- name: ListFairPlayCaseEventsToScan :many
-- A running event whose attempts changed since shortly before its last scan (a solve is judged by the lab ten minutes later), and a finished event once more after its end (until not_before).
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
                                           WHERE a.event_id = e.id AND a.received_at >= s.scanned_at - interval '15 minutes'))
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

-- name: GetFairPlayCaseByKey :one
-- The case of one key: the engine opens a key once, so a decided one stays as it is.
SELECT c.id, c.status
FROM fair_play_cases c
WHERE c.event_id = sqlc.arg(event_id) AND c.rule = sqlc.arg(rule) AND c.case_key = sqlc.arg(case_key)
ORDER BY c.sequence DESC
LIMIT 1;

-- name: CreateFairPlayCase :exec
INSERT INTO fair_play_cases (id, event_id, rule, level, case_key, opened_at, updated_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(rule), sqlc.arg(level), sqlc.arg(case_key), sqlc.arg(now), sqlc.arg(now));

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

-- name: ListFairPlayCasesPage :many
-- One page of the organiser's table. sort_key '' is the list's own order: the open and the stronger first.
SELECT c.id, c.rule, c.level, c.status, c.sequence, c.previous_case_id, c.opened_at, c.updated_at, c.outcome, c.decided_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('id', ct.team_id, 'role', ct.role,
                                                     'name', event_team_public_name(t.individual, t.event_id, t.captain_id, t.name))
                                 ORDER BY ct.role DESC, ct.team_id)
                 FROM fair_play_case_teams ct
                          JOIN event_teams t ON t.id = ct.team_id
                 WHERE ct.case_id = c.id), '[]'::jsonb)::jsonb AS teams,
       (SELECT count(*) FROM fair_play_case_facts f WHERE f.case_id = c.id)::int AS fact_count,
       -- The first fact of a case is what its row says: the task, when it happened and the few words about it.
       COALESCE(first.challenge_id, '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS challenge_id,
       COALESCE(task.snapshot ->> 'name', '')::text AS challenge_name,
       COALESCE(first.at, c.opened_at)::timestamptz AS happened_at,
       COALESCE(first.payload, '{}'::jsonb)::jsonb AS first_payload,
       trim(concat_ws(' ', author.first_name, author.last_name))::text AS author_name
FROM fair_play_cases c
LEFT JOIN LATERAL (SELECT ff.challenge_id, ff.at, ff.payload FROM fair_play_case_facts ff WHERE ff.case_id = c.id ORDER BY ff.at, ff.id LIMIT 1) first ON true
LEFT JOIN event_challenges task ON task.id = first.challenge_id
LEFT JOIN users author ON author.id::text = first.payload ->> 'author_id'
WHERE c.event_id = sqlc.arg(event_id)
  -- No status asked: every case but the withdrawn ones.
  AND CASE WHEN COALESCE(cardinality(sqlc.arg(statuses)::text[]), 0) = 0 THEN c.status <> 'withdrawn' ELSE c.status = ANY (sqlc.arg(statuses)::text[]) END
  AND (COALESCE(cardinality(sqlc.arg(rules)::text[]), 0) = 0 OR c.rule = ANY (sqlc.arg(rules)::text[]))
  AND (sqlc.arg(team_id)::uuid = '00000000-0000-0000-0000-000000000000'::uuid
    OR EXISTS (SELECT 1 FROM fair_play_case_teams x WHERE x.case_id = c.id AND x.team_id = sqlc.arg(team_id)::uuid))
  AND (sqlc.arg(search)::text = ''
    OR EXISTS (SELECT 1 FROM fair_play_case_teams s JOIN event_teams st ON st.id = s.team_id
               WHERE s.case_id = c.id AND event_team_public_name(st.individual, st.event_id, st.captain_id, st.name) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR EXISTS (SELECT 1 FROM fair_play_case_facts sf JOIN event_challenges sc ON sc.id = sf.challenge_id
               WHERE sf.case_id = c.id AND sc.snapshot ->> 'name' ILIKE '%' || sqlc.arg(search)::text || '%'))
ORDER BY
    CASE WHEN sqlc.arg(sort_key)::text = 'teams' AND NOT sqlc.arg(sort_desc)::boolean THEN
        (SELECT string_agg(lower(event_team_public_name(o.individual, o.event_id, o.captain_id, o.name)), ' ' ORDER BY ot.role DESC, ot.team_id)
         FROM fair_play_case_teams ot JOIN event_teams o ON o.id = ot.team_id WHERE ot.case_id = c.id) END,
    CASE WHEN sqlc.arg(sort_key)::text = 'teams' AND sqlc.arg(sort_desc)::boolean THEN
        (SELECT string_agg(lower(event_team_public_name(o.individual, o.event_id, o.captain_id, o.name)), ' ' ORDER BY ot.role DESC, ot.team_id)
         FROM fair_play_case_teams ot JOIN event_teams o ON o.id = ot.team_id WHERE ot.case_id = c.id) END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = 'facts' AND NOT sqlc.arg(sort_desc)::boolean THEN (SELECT count(*) FROM fair_play_case_facts f WHERE f.case_id = c.id) END,
    CASE WHEN sqlc.arg(sort_key)::text = 'facts' AND sqlc.arg(sort_desc)::boolean THEN (SELECT count(*) FROM fair_play_case_facts f WHERE f.case_id = c.id) END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = 'opened' AND NOT sqlc.arg(sort_desc)::boolean THEN COALESCE(first.at, c.opened_at) END,
    CASE WHEN sqlc.arg(sort_key)::text = 'opened' AND sqlc.arg(sort_desc)::boolean THEN COALESCE(first.at, c.opened_at) END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = '' THEN c.status = 'open' END DESC,
    CASE WHEN sqlc.arg(sort_key)::text = '' THEN c.level = 'strong' END DESC,
    c.updated_at DESC, c.id
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountFairPlayCasesPage :one
SELECT count(*)::bigint
FROM fair_play_cases c
WHERE c.event_id = sqlc.arg(event_id)
  -- No status asked: every case but the withdrawn ones.
  AND CASE WHEN COALESCE(cardinality(sqlc.arg(statuses)::text[]), 0) = 0 THEN c.status <> 'withdrawn' ELSE c.status = ANY (sqlc.arg(statuses)::text[]) END
  AND (COALESCE(cardinality(sqlc.arg(rules)::text[]), 0) = 0 OR c.rule = ANY (sqlc.arg(rules)::text[]))
  AND (sqlc.arg(team_id)::uuid = '00000000-0000-0000-0000-000000000000'::uuid
    OR EXISTS (SELECT 1 FROM fair_play_case_teams x WHERE x.case_id = c.id AND x.team_id = sqlc.arg(team_id)::uuid))
  AND (sqlc.arg(search)::text = ''
    OR EXISTS (SELECT 1 FROM fair_play_case_teams s JOIN event_teams st ON st.id = s.team_id
               WHERE s.case_id = c.id AND event_team_public_name(st.individual, st.event_id, st.captain_id, st.name) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR EXISTS (SELECT 1 FROM fair_play_case_facts sf JOIN event_challenges sc ON sc.id = sf.challenge_id
               WHERE sf.case_id = c.id AND sc.snapshot ->> 'name' ILIKE '%' || sqlc.arg(search)::text || '%'));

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

-- name: ListFairPlayCaseEvents :many
-- What stands around the facts of a case: when each of its teams solved a task the facts name (its own, or for another
-- team's flag the task of the owner) and when the subject first opened it.
WITH tasks AS (
    SELECT DISTINCT f.challenge_id
    FROM fair_play_case_facts f
    JOIN fair_play_cases c ON c.id = f.case_id AND c.event_id = sqlc.arg(event_id)
    WHERE f.case_id = sqlc.arg(case_id) AND f.challenge_id IS NOT NULL
    UNION
    SELECT DISTINCT (f.payload ->> 'owner_challenge_id')::uuid
    FROM fair_play_case_facts f
    JOIN fair_play_cases c ON c.id = f.case_id AND c.event_id = sqlc.arg(event_id)
    WHERE f.case_id = sqlc.arg(case_id) AND f.payload ? 'owner_challenge_id'
)
SELECT 'solved'::text AS kind, ct.team_id, tc.event_challenge_id AS challenge_id, s.solved_at::timestamptz AS at
FROM fair_play_case_teams ct
JOIN team_challenges tc ON tc.event_team_id = ct.team_id AND tc.event_challenge_id IN (SELECT challenge_id FROM tasks)
JOIN team_challenge_solves s ON s.team_challenge_id = tc.id
WHERE ct.case_id = sqlc.arg(case_id)
UNION ALL
SELECT 'first_open'::text, ct.team_id, o.subject_id::uuid, min(o.at)::timestamptz
FROM fair_play_case_teams ct
JOIN event_activity o ON o.event_id = sqlc.arg(event_id) AND o.kind = 'task_opened' AND o.team_id = ct.team_id
    AND o.subject_id IN (SELECT challenge_id FROM tasks)
WHERE ct.case_id = sqlc.arg(case_id) AND ct.role = 'subject'
GROUP BY ct.team_id, o.subject_id
ORDER BY at, team_id;

-- name: ListFairPlayCasePeople :many
-- The names the facts of a case need: who sent each submission they name (for readers of the attempts only) and who opened
-- a case by hand.
SELECT a.id::text AS ref, trim(concat_ws(' ', u.first_name, u.last_name))::text AS name
FROM fair_play_case_facts f
JOIN fair_play_cases c ON c.id = f.case_id AND c.event_id = sqlc.arg(event_id)
JOIN challenge_attempts a ON a.id::text = f.payload ->> 'attempt_id' AND a.event_id = c.event_id
JOIN users u ON u.id = a.user_id
WHERE f.case_id = sqlc.arg(case_id)
UNION
SELECT u.id::text, trim(concat_ws(' ', u.first_name, u.last_name))::text
FROM fair_play_case_facts f
JOIN fair_play_cases c ON c.id = f.case_id AND c.event_id = sqlc.arg(event_id)
JOIN users u ON u.id::text = f.payload ->> 'author_id'
WHERE f.case_id = sqlc.arg(case_id);

-- name: ListFairPlayTeams :many
-- The teams a case can be written about, by name.
SELECT t.id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS name
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id) AND NOT t.moderators
ORDER BY 2, 1;
