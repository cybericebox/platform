-- name: CreateTeamChallenge :one
INSERT INTO team_challenges (id, event_id, event_team_id, event_challenge_id, variant_index, snapshot, expected_flag, readiness, created_at,
                             hints, answer_key)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(event_team_id), sqlc.arg(event_challenge_id), sqlc.arg(variant_index),
        sqlc.arg(snapshot), sqlc.arg(expected_flag), sqlc.arg(readiness), sqlc.arg(created_at),
        COALESCE(sqlc.narg(hints)::jsonb, '[]'::jsonb), sqlc.narg(answer_key))
RETURNING *;

-- name: GetTeamChallenge :one
SELECT tc.id, tc.event_id, tc.event_team_id, tc.event_challenge_id, tc.variant_index,
       tc.snapshot, tc.expected_flag, tc.readiness, solved.solved_at, tc.created_at, tc.answer_key
FROM team_challenges tc
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND tc.event_challenge_id = sqlc.arg(event_challenge_id)
FOR UPDATE OF tc;

-- name: ListTeamChallenges :many
SELECT tc.id, tc.event_id, tc.event_team_id, tc.event_challenge_id, tc.variant_index,
       tc.snapshot, tc.expected_flag, tc.readiness, solved.solved_at, tc.created_at
FROM team_challenges tc
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
ORDER BY tc.created_at ASC, tc.id ASC;

-- name: ListTeamBoardChallenges :many
-- The team's board: every assignment with its current presentation metadata.
-- published_only keeps the participant board to board-published challenges;
-- the moderators board passes false to also see unpublished ones.
-- infrastructure: the assignment has a Lab binding (a stand challenge).
-- points: the task's own value. The rows come module by module in the organiser's order of modules, the tasks of a
-- module in the order of its author.
SELECT tc.id, tc.event_id, tc.event_team_id, tc.event_challenge_id, tc.variant_index,
       tc.snapshot, tc.expected_flag, tc.readiness, solved.solved_at, tc.created_at,
       tc.content_updated_at, tc.hints AS team_hints,
       ee.stage_id, ee.id AS event_exercise_id, board_binding.lab_id,
       event_team_part_phase(stage.id, tc.event_team_id, stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) AS stage_phase,
       ec.points,
       ec.order_index, ec.hints_enabled, ec.published,
       ec.hints AS board_hints, ec.hint_costs,
       pinned.name::text AS module_name,
       EXISTS (SELECT 1
               FROM lab_bindings lb
               WHERE lb.event_team_id = tc.event_team_id
                 AND lb.event_challenge_id = tc.event_challenge_id)::boolean AS infrastructure
FROM team_challenges tc
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
LEFT JOIN event_stages stage ON stage.id = ee.stage_id
LEFT JOIN lab_bindings board_binding ON board_binding.event_team_id=tc.event_team_id AND board_binding.event_challenge_id=tc.event_challenge_id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND (ec.published OR NOT sqlc.arg(published_only)::boolean)
  -- A task of an upcoming stage is hidden from participants entirely; the moderators board keeps everything.
  AND (NOT sqlc.arg(published_only)::boolean
    OR event_team_part_phase(stage.id, tc.event_team_id, stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) <> 0)
ORDER BY ee.sort_order, ee.created_at, ee.id, ec.order_index, tc.id;

-- name: ListTeamChallengePrerequisites :many
-- Every prerequisite edge of the team's assigned challenges, named by the
-- team's own snapshot of the prerequisite (fallback: the board snapshot) and
-- marked solved when the team solved it.
SELECT prerequisite.challenge_id,
       prerequisite.prerequisite_challenge_id,
       COALESCE(own.snapshot->>'name', board.snapshot->>'name', '')::text AS name,
       -- a withdrawn question counts as passed for what waits for it
       (solved.solved_at IS NOT NULL OR event_question_withdrawn(prerequisite.prerequisite_challenge_id))::boolean AS solved
FROM team_challenges tc
JOIN event_challenge_prerequisites prerequisite ON prerequisite.challenge_id = tc.event_challenge_id
JOIN event_challenges board ON board.id = prerequisite.prerequisite_challenge_id
LEFT JOIN team_challenges own ON own.event_team_id = tc.event_team_id
                             AND own.event_challenge_id = prerequisite.prerequisite_challenge_id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = own.id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
ORDER BY prerequisite.challenge_id, board.order_index, prerequisite.prerequisite_challenge_id;

-- name: CountEventChallengeSolves :many
-- Accepted solves per board challenge by admitted, non-hidden teams, plus the
-- caller's own team even when it is hidden or not admitted. A cutoff (freeze)
-- keeps every team's solves before it, including the caller's team.
SELECT tc.event_challenge_id, count(*)::bigint AS solves
FROM team_challenge_solves solved
JOIN team_challenges tc ON tc.id = solved.team_challenge_id
JOIN event_teams team ON team.id = tc.event_team_id
WHERE tc.event_id = sqlc.arg(event_id)
  AND (team.id = sqlc.arg(own_team_id)::uuid
    OR event_team_visible(team.hidden, team.moderators, team.event_id, team.individual, team.admitted_manually,
                            team.admission_locked, team.member_count))
  AND (sqlc.narg(cutoff)::timestamptz IS NULL OR solved.solved_at < sqlc.narg(cutoff)::timestamptz)
GROUP BY tc.event_challenge_id;

-- name: ListEventChallengeSolves :many
-- One page of who solved a board challenge: the same team population as the
-- solve counts, named like the public scoreboard names its rows. Oldest solve
-- first; the cursor is the solve id (team_challenge_id) and the keyset is
-- (solved_at, team_challenge_id), so a page never skips or repeats a row. first_blood is read-time: the earliest solve among the
-- visible teams.
SELECT team.id AS event_team_id,
       event_team_public_name(team.individual, team.event_id, team.captain_id, team.name)::text AS team_name,
       (team.individual AND NOT EXISTS (SELECT 1
                                    FROM event_participants named
                                    JOIN event_configs named_config ON named_config.event_id = named.event_id
                                    WHERE named.event_id = team.event_id AND named.user_id = team.captain_id
                                      AND named_config.allow_pseudonyms AND NULLIF(btrim(named.pseudonym), '') IS NOT NULL))::boolean AS name_is_real,
       solved.solved_at,
       tc.id AS team_challenge_id,
       (visible.is_visible
        AND NOT EXISTS (SELECT 1
                        FROM team_challenge_solves other
                        JOIN team_challenges other_tc ON other_tc.id = other.team_challenge_id
                        JOIN event_teams other_team ON other_team.id = other_tc.event_team_id
                        WHERE other_tc.event_challenge_id = tc.event_challenge_id
                          AND event_team_visible(other_team.hidden, other_team.moderators, other_team.event_id, other_team.individual,
                                                 other_team.admitted_manually, other_team.admission_locked, other_team.member_count)
                          AND (other.solved_at, other.team_challenge_id) < (solved.solved_at, tc.id)))::boolean AS first_blood
FROM team_challenge_solves solved
JOIN team_challenges tc ON tc.id = solved.team_challenge_id
JOIN event_teams team ON team.id = tc.event_team_id
CROSS JOIN LATERAL (SELECT event_team_visible(team.hidden, team.moderators, team.event_id, team.individual,
                                               team.admitted_manually, team.admission_locked, team.member_count) AS is_visible) visible
WHERE tc.event_id = sqlc.arg(event_id)
  AND tc.event_challenge_id = sqlc.arg(event_challenge_id)
  AND (team.id = sqlc.arg(own_team_id)::uuid
    OR visible.is_visible)
  AND (sqlc.narg(cutoff)::timestamptz IS NULL OR solved.solved_at < sqlc.narg(cutoff)::timestamptz)
  AND (sqlc.narg(after_id)::uuid IS NULL
    OR (solved.solved_at, tc.id) > (SELECT after_solve.solved_at, after_solve.team_challenge_id
                                    FROM team_challenge_solves after_solve
                                    WHERE after_solve.team_challenge_id = sqlc.narg(after_id)::uuid))
ORDER BY solved.solved_at ASC, tc.id ASC
LIMIT sqlc.arg(row_limit);

-- name: ListFileSizes :many
-- Batch size lookup for board attachments; missing files are simply absent.
SELECT id, size_bytes
FROM files
WHERE id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ListEventChallengeAvailability :many
-- Board configuration and preparation state are distinct: every configured
-- challenge is returned, including those with no materialized team rows yet.
SELECT ec.id AS event_challenge_id,
       count(tc.id)::bigint AS total,
       count(tc.id) FILTER (WHERE tc.readiness = 0)::bigint AS preparing,
       count(tc.id) FILTER (WHERE tc.readiness = 1)::bigint AS ready,
       count(tc.id) FILTER (WHERE tc.readiness = 2)::bigint AS available,
       count(tc.id) FILTER (WHERE tc.readiness = 3 OR lb.readiness = 2)::bigint AS failed
FROM event_challenges ec
LEFT JOIN team_challenges tc ON tc.event_challenge_id = ec.id
LEFT JOIN lab_bindings lb ON lb.event_team_id = tc.event_team_id
                         AND lb.event_challenge_id = tc.event_challenge_id
WHERE ec.event_exercise_id = sqlc.arg(event_exercise_id)
GROUP BY ec.id;

-- name: UpdateTeamChallengeReadiness :execrows
UPDATE team_challenges
SET readiness = sqlc.arg(readiness)
WHERE id = sqlc.arg(id)
  AND readiness = sqlc.arg(expected_readiness);

-- name: PublishAvailableTeamChallenges :many
-- Ready -> Published for board-published challenges. A challenge without a lab
-- binding is static and opens at once; one with a binding is infrastructure
-- and opens only when the caller passes the event's strict barrier.
UPDATE team_challenges tc
SET readiness = 2
FROM event_challenges ec
WHERE tc.event_id = sqlc.arg(event_id)
  AND ec.id = tc.event_challenge_id
  AND ec.published
  AND tc.readiness = 1
  AND NOT EXISTS (SELECT 1 FROM lab_bindings lb LEFT JOIN event_team_labs lab ON lab.id=lb.lab_id
   WHERE lb.event_team_id=tc.event_team_id AND lb.event_challenge_id=tc.event_challenge_id
    AND (lab.id IS NULL OR lab.agent_uid='' OR lab.agent_generation<=0))
  AND EXISTS (SELECT 1
              FROM event_teams team
              WHERE team.id = tc.event_team_id
                AND (team.moderators OR (event_team_formed(team.event_id, team.formed_at)
                  -- static tasks are prepared before a team forms: one that lost its admission meanwhile gets none
                  AND event_team_admitted(team.event_id, team.individual, team.admitted_manually,
                                          team.admission_locked, team.member_count))))
  AND (NOT EXISTS(SELECT 1 FROM lab_bindings lb WHERE lb.event_team_id=tc.event_team_id AND lb.event_challenge_id=tc.event_challenge_id)
 OR (NOT sqlc.arg(use_reveal_barriers)::boolean AND sqlc.arg(labs_open)::boolean)
 OR (sqlc.arg(use_reveal_barriers)::boolean
  AND EXISTS(SELECT 1 FROM events e WHERE e.id=tc.event_id AND e.infrastructure_allowed
    AND e.lifecycle_configured AND event_started(e.start_at,e.start_mode,e.started_at,now()) AND (e.finish_at IS NULL OR e.finish_at>now()) AND (e.manual_finished_at IS NULL OR e.manual_finished_at>now()))
  AND EXISTS(SELECT 1 FROM lab_bindings lb JOIN event_team_labs l ON l.id=lb.lab_id
   JOIN event_exercises ee ON ee.id=l.event_exercise_id JOIN event_configs cfg ON cfg.event_id=ee.event_id
   LEFT JOIN event_lab_reveal_barriers barrier ON barrier.event_exercise_id=ee.id AND barrier.revision=ee.revision
   WHERE lb.event_team_id=tc.event_team_id AND lb.event_challenge_id=tc.event_challenge_id AND lb.readiness=1
    AND l.desired_state='Running' AND l.logical_closed_at IS NULL AND l.actual_state='Running' AND l.runtime_ready
    AND l.agent_uid<>'' AND l.agent_generation>0 AND l.observed_revision=l.desired_revision
    AND (cfg.task_reveal_mode='as_ready'
     OR (cfg.task_reveal_mode='all_ready' AND (
        -- Behind an opened barrier (all were Ready, or the reveal timeout opened it) a team gets the tasks only when
        -- its lab passes the barrier's own Ready test, the one the timeout alarm's stuck list uses too.
        (barrier.mode='all_ready' AND barrier.opened_at IS NOT NULL AND event_team_lab_reveal_ready(tc.event_team_id, ee.id))
        -- A team outside the cohort (admitted after the cohort was fixed at the start) never waits for the others:
        -- it gets each task as soon as its own Lab is ready. The moderators team is not a participant and waits.
        OR (barrier.event_exercise_id IS NOT NULL AND NOT tc.event_team_id = ANY(barrier.eligible_team_ids)
            AND NOT EXISTS(SELECT 1 FROM event_teams own WHERE own.id=tc.event_team_id AND own.moderators))))))))
RETURNING tc.event_team_id;

-- name: PublishStartedStaticTeamChallenges :execrows
-- One team's static tasks (no lab binding), Ready -> Published, from the start
-- of the event on. A board read runs it, so tasks prepared before the start are
-- there at the start itself, not at the next stand pass. `at` is the clock of
-- the database.
UPDATE team_challenges tc
SET readiness = 2
FROM event_challenges ec, events e, event_teams team
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND tc.readiness = 1
  AND ec.id = tc.event_challenge_id
  AND ec.published
  AND e.id = tc.event_id
  AND e.lifecycle_configured
  AND event_started(e.start_at, e.start_mode, e.started_at, sqlc.arg(at)::timestamptz)
  AND team.id = tc.event_team_id
  AND (team.moderators OR (event_team_formed(team.event_id, team.formed_at)
    AND event_team_admitted(team.event_id, team.individual, team.admitted_manually,
                            team.admission_locked, team.member_count)))
  AND NOT EXISTS (SELECT 1 FROM lab_bindings lb
                  WHERE lb.event_team_id = tc.event_team_id AND lb.event_challenge_id = tc.event_challenge_id);

-- name: ListTeamChallengesForRefresh :many
-- Team assignments of board challenges whose source content is switched.
SELECT tc.id, tc.event_team_id, tc.event_challenge_id, tc.variant_index, tc.snapshot, tc.hints,
       tc.expected_flag, (solved.solved_at IS NOT NULL)::boolean AS solved, team.moderators, tc.answer_key
FROM team_challenges tc
JOIN event_teams team ON team.id = tc.event_team_id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
WHERE tc.event_challenge_id = ANY (sqlc.arg(ids)::uuid[])
ORDER BY tc.id
FOR UPDATE OF tc;

-- name: UpdateTeamChallengeContent :execrows
-- content_changed marks a participant-visible change ("Updated").
UPDATE team_challenges
SET variant_index      = sqlc.arg(variant_index),
    snapshot           = sqlc.arg(snapshot),
    hints              = sqlc.arg(hints),
    expected_flag      = sqlc.arg(expected_flag),
    answer_key         = sqlc.narg(answer_key),
    content_updated_at = CASE WHEN sqlc.arg(content_changed)::boolean THEN sqlc.arg(now)::timestamptz
                              ELSE content_updated_at END
WHERE id = sqlc.arg(id);

-- name: GetTeamChallengeHints :one
-- One assignment's hint texts plus the board's canonical hints and costs.
SELECT tc.id, tc.event_id, tc.event_team_id, tc.event_challenge_id, tc.readiness, tc.hints AS team_hints,
       ec.hints AS board_hints, ec.hint_costs, ec.hints_enabled, ec.published,
       (solved.solved_at IS NOT NULL)::boolean AS solved,
       event_team_part_phase(stage.id, tc.event_team_id, stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) AS stage_phase
FROM team_challenges tc
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
LEFT JOIN event_stages stage ON stage.id = ee.stage_id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND tc.event_challenge_id = sqlc.arg(event_challenge_id)
FOR UPDATE OF tc;

-- name: CreateHintUnlock :one
-- Idempotent per team and hint: a repeated unlock returns the first one.
WITH inserted AS (
    INSERT INTO team_challenge_hint_unlocks (team_challenge_id, hint_id, event_id, event_team_id, event_challenge_id,
                                             unlocked_by, unlocked_at, cost)
    VALUES (sqlc.arg(team_challenge_id), sqlc.arg(hint_id), sqlc.arg(event_id), sqlc.arg(event_team_id),
            sqlc.arg(event_challenge_id), sqlc.narg(unlocked_by), sqlc.arg(unlocked_at), sqlc.arg(cost))
    ON CONFLICT (team_challenge_id, hint_id) DO NOTHING
    RETURNING team_challenge_id, hint_id, unlocked_by, unlocked_at, cost, true AS created
)
SELECT inserted.team_challenge_id, inserted.hint_id, inserted.unlocked_by, inserted.unlocked_at, inserted.cost, inserted.created
FROM inserted
UNION ALL
SELECT existing.team_challenge_id, existing.hint_id, existing.unlocked_by, existing.unlocked_at, existing.cost, false
FROM team_challenge_hint_unlocks existing
WHERE existing.team_challenge_id = sqlc.arg(team_challenge_id)
  AND existing.hint_id = sqlc.arg(hint_id)
  AND NOT EXISTS (SELECT 1 FROM inserted);

-- name: ListTeamHintUnlocks :many
SELECT unlock.team_challenge_id, unlock.event_challenge_id, unlock.hint_id, unlock.unlocked_at, unlock.cost,
       COALESCE(NULLIF(btrim(concat_ws(' ', person.first_name, person.last_name)), ''), '')::text AS unlocked_by_name
FROM team_challenge_hint_unlocks unlock
LEFT JOIN users person ON person.id = unlock.unlocked_by
WHERE unlock.event_team_id = sqlc.arg(event_team_id)
ORDER BY unlock.unlocked_at, unlock.hint_id;

-- name: ListEventHintUnlocks :many
-- Who unlocked which hint (moderators): team public name, member, cost.
SELECT unlock.event_team_id, unlock.event_challenge_id, unlock.hint_id, unlock.unlocked_at, unlock.cost,
       unlock.unlocked_by,
       event_team_public_name(team.individual, team.event_id, team.captain_id, team.name)::text AS team_name,
       COALESCE(ec.snapshot->>'name', '')::text AS challenge_name,
       ec.hints AS board_hints,
       COALESCE(NULLIF(btrim(concat_ws(' ', person.first_name, person.last_name)), ''), person.email, '')::text AS unlocked_by_name
FROM team_challenge_hint_unlocks unlock
JOIN event_teams team ON team.id = unlock.event_team_id
JOIN event_challenges ec ON ec.id = unlock.event_challenge_id
LEFT JOIN users person ON person.id = unlock.unlocked_by
WHERE unlock.event_id = sqlc.arg(event_id)
ORDER BY unlock.unlocked_at DESC, unlock.hint_id
LIMIT 1000;

-- name: ListEventHintUnlocksPage :many
-- One page of the hint unlocks: filtered, sorted by a chosen column and continued after the (key, hint, team task) of
-- the last row. The key is text for every column (a time and a number are padded so that text order is their order).
-- total is how many unlocks the filters match, whatever the page.
SELECT page.*
FROM (
    SELECT unlock.team_challenge_id, unlock.event_team_id, unlock.event_challenge_id, unlock.hint_id, unlock.unlocked_at,
           unlock.cost, unlock.unlocked_by, named.team_name, named.challenge_name, named.unlocked_by_name, named.hint_index,
           (CASE sqlc.arg(sort_by)::text
                WHEN 'time' THEN to_char(unlock.unlocked_at AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS')
                WHEN 'team' THEN lower(named.team_name)
                WHEN 'task' THEN lower(named.challenge_name)
                WHEN 'hint' THEN lpad((named.hint_index + 1)::text, 12, '0')
                WHEN 'openedBy' THEN lower(named.unlocked_by_name)
                WHEN 'cost' THEN lpad(unlock.cost::text, 12, '0')
                ELSE '' END)::text AS sort_key,
           count(*) OVER () AS total
    FROM team_challenge_hint_unlocks unlock
    JOIN event_teams team ON team.id = unlock.event_team_id
    JOIN event_challenges ec ON ec.id = unlock.event_challenge_id
    LEFT JOIN users person ON person.id = unlock.unlocked_by
    CROSS JOIN LATERAL (
        SELECT event_team_public_name(team.individual, team.event_id, team.captain_id, team.name)::text AS team_name,
               COALESCE(ec.snapshot->>'name', '')::text AS challenge_name,
               COALESCE(NULLIF(btrim(concat_ws(' ', person.first_name, person.last_name)), ''), person.email, '')::text AS unlocked_by_name,
               COALESCE((SELECT h.n - 1 FROM jsonb_array_elements(ec.hints) WITH ORDINALITY h(v, n)
                         WHERE h.v ->> 'id' = unlock.hint_id::text LIMIT 1), -1)::integer AS hint_index
    ) named
    WHERE unlock.event_id = sqlc.arg(event_id)::uuid
      AND (sqlc.narg(team_id)::uuid IS NULL OR unlock.event_team_id = sqlc.narg(team_id)::uuid)
      AND (sqlc.narg(participant_id)::uuid IS NULL OR unlock.unlocked_by = sqlc.narg(participant_id)::uuid)
      AND (sqlc.narg(challenge_id)::uuid IS NULL OR unlock.event_challenge_id = sqlc.narg(challenge_id)::uuid)
      AND (sqlc.narg(from_at)::timestamptz IS NULL OR unlock.unlocked_at >= sqlc.narg(from_at)::timestamptz)
      AND (sqlc.narg(to_at)::timestamptz IS NULL OR unlock.unlocked_at < sqlc.narg(to_at)::timestamptz)
      AND (sqlc.arg(search)::text = ''
           OR strpos(lower(concat_ws(' ', named.team_name, named.challenge_name, named.unlocked_by_name)), lower(sqlc.arg(search)::text)) > 0)
) page
WHERE sqlc.arg(first_page)::bool
   OR (sqlc.arg(descending)::bool AND (page.sort_key, page.hint_id, page.team_challenge_id)
        < (sqlc.arg(after_key)::text, sqlc.arg(after_hint)::uuid, sqlc.arg(after_team_challenge)::uuid))
   OR (NOT sqlc.arg(descending)::bool AND (page.sort_key, page.hint_id, page.team_challenge_id)
        > (sqlc.arg(after_key)::text, sqlc.arg(after_hint)::uuid, sqlc.arg(after_team_challenge)::uuid))
ORDER BY CASE WHEN sqlc.arg(descending)::bool THEN page.sort_key END DESC,
         CASE WHEN NOT sqlc.arg(descending)::bool THEN page.sort_key END ASC,
         CASE WHEN sqlc.arg(descending)::bool THEN page.hint_id END DESC,
         CASE WHEN NOT sqlc.arg(descending)::bool THEN page.hint_id END ASC,
         CASE WHEN sqlc.arg(descending)::bool THEN page.team_challenge_id END DESC,
         CASE WHEN NOT sqlc.arg(descending)::bool THEN page.team_challenge_id END ASC
LIMIT sqlc.arg(limit_val);

-- name: ListTeamSolveAwards :many
-- Per solved task of the team: the points the team holds for it now (the solve reward after hints, with
-- balance-mode penalties), the hint cost charged to the solve and the member who submitted the first accepted answer.
SELECT tc.id AS team_challenge_id,
       COALESCE(score.points, 0)::integer AS awarded_points,
       COALESCE(hint.penalty, 0)::integer AS hint_penalty,
       COALESCE(score.bonus, 0)::integer AS first_solve_bonus,
       solver.user_id::uuid AS solver_id,
       solver.name::text AS solver_name
FROM team_challenges tc
CROSS JOIN LATERAL (
    SELECT a.user_id, event_participant_public_name(a.event_id, a.user_id) AS name
    FROM effective_challenge_attempts a
    WHERE a.team_challenge_id = tc.id AND a.effective_correct
    ORDER BY a.received_at ASC, a.id ASC
    LIMIT 1
) solver
LEFT JOIN (
    SELECT s.team_challenge_id::uuid AS team_challenge_id, sum(s.points)::integer AS points, sum(s.bonus)::integer AS bonus
    FROM event_teams team
    CROSS JOIN LATERAL event_solved_scores_at(team.event_id, NULL, NULL) s
    WHERE team.id = sqlc.arg(event_team_id) AND s.event_team_id = team.id
    GROUP BY 1
) score ON score.team_challenge_id = tc.id
LEFT JOIN LATERAL (
    SELECT sum(unlock.cost) AS penalty
    FROM team_challenge_hint_unlocks unlock
    LEFT JOIN event_configs config ON config.event_id = unlock.event_id
    LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = unlock.team_challenge_id
    WHERE unlock.team_challenge_id = tc.id
      AND (COALESCE(config.hint_charge_mode, 0) = 1 OR solved.solved_at >= unlock.unlocked_at)
) hint ON TRUE
WHERE tc.event_team_id = sqlc.arg(event_team_id);

-- name: LockEventExerciseVariantPick :exec
-- Serializes the variant pick of one event exercise: concurrent preparations
-- count the teams per variant one after another, never from the same snapshot.
SELECT pg_advisory_xact_lock(hashtextextended('event-exercise-variant:' || sqlc.arg(event_exercise_id)::uuid, 0));

-- name: CountEventExerciseVariantTeams :many
-- Teams per variant of one event exercise (every revision: a source switch
-- keeps the event exercise and its challenges). The moderators team takes no
-- variant slot.
SELECT tc.variant_index, count(DISTINCT tc.event_team_id)::bigint AS teams
FROM team_challenges tc
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
JOIN event_teams team ON team.id = tc.event_team_id
WHERE ec.event_exercise_id = sqlc.arg(event_exercise_id)
  AND NOT team.moderators
GROUP BY tc.variant_index;

-- name: GetTeamEventExerciseVariant :one
-- The variant a team already has for an event exercise, among the variants the
-- current version still has: a retained row of a terminal Lab may keep an index
-- a source switch dropped while the team's other rows were re-picked.
SELECT tc.variant_index
FROM team_challenges tc
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND ec.event_exercise_id = sqlc.arg(event_exercise_id)
  AND tc.variant_index >= 0
  AND tc.variant_index < sqlc.arg(variant_count)::integer
ORDER BY tc.created_at DESC, tc.id DESC
LIMIT 1;

-- name: ListTeamChallengeCopies :many
-- Every team copy of the tasks of one event set, with the team name, for the organizers' "copies differ" check.
SELECT tc.id, tc.event_team_id, tc.event_challenge_id, tc.variant_index, tc.snapshot, tc.hints,
       (solved.solved_at IS NOT NULL)::boolean AS solved, team.moderators,
       event_team_public_name(team.individual, team.event_id, team.captain_id, team.name)::text AS team_name
FROM team_challenges tc
JOIN event_teams team ON team.id = tc.event_team_id
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
WHERE ec.event_exercise_id = sqlc.arg(event_exercise_id)
ORDER BY ec.order_index, team.name, tc.id;

-- name: GetTeamTaskAccessFacts :one
-- What the one rule of task access (model/taskAccess) needs about a task of a team at a moment, in one read and without
-- a lock: the team's copy readiness, the organiser's publication, a removed set, the phase of the part at the given
-- moment and whether every prerequisite is solved by the team.
SELECT tc.id,
       tc.event_id,
       tc.readiness,
       tc.snapshot,
       ec.published,
       (ee.status = 2)::boolean AS detached,
       EXISTS (SELECT 1 FROM event_question_standing_corrections withdrawal
               WHERE withdrawal.event_challenge_id = tc.event_challenge_id AND withdrawal.kind = 2)::boolean AS withdrawn,
       ee.id AS event_exercise_id,
       ee.open_mode,
       ee.shown_before_open,
       COALESCE(ee.kept_after_close, stage.keep_readable, true)::boolean AS kept_after_close,
       COALESCE(event_exercise_opens_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds), 'epoch')::timestamptz AS open_at,
       COALESCE(event_exercise_closes_at(ee.close_at, ee.close_after_seconds,
           event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at)), 'epoch')::timestamptz AS close_at,
       ee.opened_at,
       COALESCE(NOT EXISTS (SELECT 1
                            FROM event_exercise_after a
                            WHERE a.event_exercise_id = ee.id
                              AND NOT event_exercise_finished(tc.event_team_id, a.after_id)), true)::boolean AS after_done,
       event_team_part_phase(stage.id, tc.event_team_id, stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) AS stage_phase,
       COALESCE(NOT EXISTS (SELECT 1
                   FROM event_challenge_prerequisites prerequisite
                            LEFT JOIN team_challenges own ON own.event_team_id = tc.event_team_id
                       AND own.event_challenge_id = prerequisite.prerequisite_challenge_id
                            LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = own.id
                   WHERE prerequisite.challenge_id = tc.event_challenge_id
                     AND solved.team_challenge_id IS NULL
                     AND NOT event_question_withdrawn(prerequisite.prerequisite_challenge_id)), true)::boolean AS prerequisites_solved
FROM team_challenges tc
         JOIN event_challenges ec ON ec.id = tc.event_challenge_id
         JOIN event_exercises ee ON ee.id = ec.event_exercise_id
         LEFT JOIN event_stages stage ON stage.id = ee.stage_id
WHERE tc.event_team_id = sqlc.arg(event_team_id)
  AND tc.event_challenge_id = sqlc.arg(event_challenge_id);

-- name: ListTeamBigTasks :many
-- The big tasks the team has on its board (at least one published question prepared for it), with their place, the
-- narrative of the pinned version and the team's count of questions and solved ones. The one rule of task access
-- (model/taskAccess) decides their state; this only reads the facts.
SELECT ee.id,
       ee.sort_order,
       ee.open_mode,
       ee.shown_before_open,
       COALESCE(ee.kept_after_close, stage.keep_readable, true)::boolean AS kept_after_close,
       COALESCE(event_exercise_opens_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds), 'epoch')::timestamptz AS open_at,
       COALESCE(event_exercise_closes_at(ee.close_at, ee.close_after_seconds,
           event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at)), 'epoch')::timestamptz AS close_at,
       ee.opened_at,
       pinned.name::text AS name,
       pinned.narrative AS narrative,
       -- What the generated cover of the module is chosen from, of the connected version; an event copy takes the
       -- arrangement of the catalog module it was made from.
       COALESCE(pinned.description, '')::text AS description,
       COALESCE(pinned.tags, '{}')::text[] AS tags,
       (SELECT CASE WHEN ex.owner_event_id IS NOT NULL THEN COALESCE(ex.forked_from_exercise_id, ex.id) ELSE ex.id END
        FROM exercises ex WHERE ex.id = pinned.exercise_id)::uuid AS module_id,
       event_team_part_phase(stage.id, sqlc.arg(event_team_id)::uuid, stage.opens_at, stage.closes_at, stage.start_mode, stage.started_at, sqlc.arg(at)::timestamptz) AS stage_phase,
       COALESCE(NOT EXISTS (SELECT 1
                            FROM event_exercise_after a
                            WHERE a.event_exercise_id = ee.id
                              AND NOT event_exercise_finished(sqlc.arg(event_team_id)::uuid, a.after_id)), true)::boolean AS after_done,
       (SELECT count(*)
        FROM event_challenges ec
                 JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = sqlc.arg(event_team_id)::uuid AND tc.readiness = 2
        WHERE ec.event_exercise_id = ee.id AND ec.published AND ec.task_type <> 6)::integer AS total,
       (SELECT count(*)
        FROM event_challenges ec
                 JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = sqlc.arg(event_team_id)::uuid AND tc.readiness = 2
                 JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
        WHERE ec.event_exercise_id = ee.id AND ec.published AND ec.task_type <> 6)::integer AS solved
FROM event_exercises ee
         JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
         LEFT JOIN event_stages stage ON stage.id = ee.stage_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status <> 2
  AND EXISTS (SELECT 1
              FROM event_challenges ec
                       JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = sqlc.arg(event_team_id)::uuid AND tc.readiness = 2
              WHERE ec.event_exercise_id = ee.id AND ec.published)
ORDER BY ee.sort_order, ee.created_at, ee.id;

-- name: ListTeamBigTaskAfter :many
-- For every big task of the event, the big tasks it comes after, with their names and whether the team finished them.
SELECT a.event_exercise_id,
       a.after_id,
       pinned.name::text AS after_name,
       event_exercise_finished(sqlc.arg(event_team_id)::uuid, a.after_id)::boolean AS finished
FROM event_exercise_after a
         JOIN event_exercises ee ON ee.id = a.after_id
         JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
WHERE a.event_id = sqlc.arg(event_id)
ORDER BY a.event_exercise_id, a.after_id;
