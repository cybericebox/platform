-- name: CreateQuestionCorrection :exec
INSERT INTO event_question_corrections (id, event_id, event_challenge_id, kind, answer, withdraw_mode, undoes_id, reason, created_by, created_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(event_challenge_id), sqlc.arg(kind), sqlc.narg(answer), sqlc.narg(withdraw_mode),
        sqlc.narg(undoes_id), sqlc.arg(reason), sqlc.arg(created_by), sqlc.arg(created_at));

-- name: GetQuestionCorrection :one
SELECT c.*, EXISTS (SELECT 1 FROM event_question_corrections undo WHERE undo.undoes_id = c.id)::boolean AS undone
FROM event_question_corrections c
WHERE c.id = sqlc.arg(id)
  AND c.event_id = sqlc.arg(event_id);

-- name: ListQuestionCorrections :many
-- The log of corrections of an event (newest first), with whether each stands. A question narrows it.
SELECT c.id, c.event_challenge_id, c.kind, c.answer, c.withdraw_mode, c.undoes_id, c.reason, c.created_by, c.created_at,
       (c.kind IN (1, 2) AND NOT EXISTS (SELECT 1 FROM event_question_corrections undo WHERE undo.undoes_id = c.id))::boolean AS standing
FROM event_question_corrections c
WHERE c.event_id = sqlc.arg(event_id)
  AND (sqlc.narg(event_challenge_id)::uuid IS NULL OR c.event_challenge_id = sqlc.narg(event_challenge_id)::uuid)
ORDER BY c.created_at DESC, c.id DESC;

-- name: ListStandingAnswerCorrections :many
-- The answers accepted too for one question (the corrections that stand).
SELECT id, answer::text AS answer, created_by
FROM event_question_standing_corrections
WHERE event_challenge_id = sqlc.arg(event_challenge_id) AND kind = 1
ORDER BY created_at, id;

-- name: ListWithdrawnQuestions :many
-- The questions of an event that stand withdrawn: the board says so with one word.
SELECT event_challenge_id
FROM event_question_standing_corrections
WHERE event_id = sqlc.arg(event_id) AND kind = 2;

-- name: GetStandingWithdrawal :one
SELECT id, withdraw_mode, created_by, created_at
FROM event_question_standing_corrections
WHERE event_challenge_id = sqlc.arg(event_challenge_id) AND kind = 2;

-- name: LockEventChallengeShared :one
-- An answer or a hint takes this before it reads whether the question is withdrawn or which answers are accepted too, and
-- before any lab or team row: a correction (which holds the same row for an update) then waits for the ones in flight and
-- those after it see what it did. Answers do not wait for one another.
SELECT id
FROM event_challenges
WHERE id = sqlc.arg(id)
FOR SHARE;

-- name: GetEventChallengeForPreview :one
-- The question a preview reads: no lock, a preview never holds up an answer.
SELECT ec.id, ec.event_exercise_id, ec.snapshot
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ec.id = sqlc.arg(id)
  AND ee.event_id = sqlc.arg(event_id);

-- name: LockEventChallengeForCorrection :one
-- Corrections of one question go one at a time; the answer options are read under the same lock.
SELECT ec.id, ec.event_exercise_id, ec.snapshot
FROM event_challenges ec
JOIN event_exercises ee ON ee.id = ec.event_exercise_id
WHERE ec.id = sqlc.arg(id)
  AND ee.event_id = sqlc.arg(event_id)
FOR NO KEY UPDATE OF ec;

-- name: ListQuestionAttemptsToRejudge :many
-- The answers to a question a person has not ruled on and that are not correct now: they are judged again when an answer is
-- accepted too. A reviewed question is not judged by value, and an answer after a verdict stays as the person decided.
SELECT e.id, e.event_team_id, e.team_challenge_id, e.answer, e.received_at, tc.variant_index
FROM effective_challenge_attempts e
JOIN challenge_attempts a ON a.id = e.id
JOIN team_challenges tc ON tc.id = e.team_challenge_id
WHERE tc.event_challenge_id = sqlc.arg(event_challenge_id)
  AND NOT a.reviewed
  AND e.decision = 0
  AND NOT e.effective_correct
  -- a superset of what the options of the question accept (case and edge spaces); the exact comparison is made in code
  AND lower(btrim(e.answer)) = lower(btrim(sqlc.arg(value)::text))
ORDER BY e.team_challenge_id, e.received_at, e.id;

-- name: ListQuestionVariants :many
-- The variants of a question the teams hold: the items each shows, the key that judges it and how many teams have it.
SELECT DISTINCT ON (tc.variant_index) tc.variant_index, tc.snapshot, tc.answer_key,
       count(*) OVER (PARTITION BY tc.variant_index)::bigint AS teams
FROM team_challenges tc
WHERE tc.event_challenge_id = sqlc.arg(event_challenge_id)
ORDER BY tc.variant_index, tc.created_at, tc.id;

-- name: GetQuestionExpectedValues :one
-- How many different expected values the teams hold for one question (more than one: the answer is the team's own) and one of them.
SELECT count(DISTINCT expected_flag)::bigint AS different, COALESCE(min(expected_flag), '')::text AS one
FROM team_challenges
WHERE event_challenge_id = sqlc.arg(event_challenge_id);

-- name: SetCorrectionPreviewSnapshot :exec
-- The first statement of a preview: it reads one consistent state of the results and holds no lock on the teams.
SET TRANSACTION ISOLATION LEVEL REPEATABLE READ;

-- name: SetCorrectionPreviewTimeout :exec
SELECT set_config('statement_timeout', sqlc.arg(milliseconds)::text, true);

-- name: ListCorrectionStandingDecisions :many
-- The attempts whose latest verdict is one a correction gave: undoing the correction takes these back.
SELECT d.challenge_attempt_id, a.team_challenge_id, a.event_team_id
FROM challenge_attempt_decisions d
JOIN challenge_attempts a ON a.id = d.challenge_attempt_id
JOIN effective_challenge_attempts e ON e.id = d.challenge_attempt_id AND e.decision_id = d.id
WHERE d.correction_id = sqlc.arg(correction_id);

-- name: CreateCorrectionHintRefund :exec
INSERT INTO event_correction_hint_refunds (correction_id, team_challenge_id, hint_id)
VALUES (sqlc.arg(correction_id), sqlc.arg(team_challenge_id), sqlc.arg(hint_id))
ON CONFLICT DO NOTHING;

-- name: ListHintUnlocksAfter :many
SELECT hint_id, unlocked_at, cost
FROM team_challenge_hint_unlocks
WHERE team_challenge_id = sqlc.arg(team_challenge_id)
  AND unlocked_at > sqlc.arg(after);

-- name: CreateCorrectionFrozenPoints :exec
-- The points every solver of a question holds now (what the scoring reads), kept for the question being withdrawn.
INSERT INTO event_correction_frozen_points (correction_id, team_challenge_id, points)
SELECT sqlc.arg(correction_id)::uuid, score.team_challenge_id::uuid, score.points::integer
FROM event_solved_scores_at(sqlc.arg(event_id)::uuid, NULL::timestamptz, NULL::uuid) score
WHERE score.event_challenge_id::uuid = sqlc.arg(event_challenge_id)::uuid AND (score.solve OR score.points > 0);

-- name: UpdateTeamChallengeSolveAward :exec
-- A solve that moved to the moment its answer was sent gets the fixed award of that moment.
UPDATE team_challenge_solves
SET awarded_points = sqlc.arg(awarded_points)
WHERE team_challenge_id = sqlc.arg(team_challenge_id);

-- name: ListTeamsMemberUserIDs :many
-- The approved people of the given teams of an event: who a correction is told to.
SELECT DISTINCT user_id
FROM event_participants
WHERE event_id = sqlc.arg(event_id)
  AND status = 2
  AND team_id = ANY (sqlc.arg(team_ids)::uuid[]);

-- name: ListQuestionOpeners :many
-- The teams that opened a question (a lab, a hint, an answer): who is told when it is withdrawn.
SELECT DISTINCT tc.event_team_id
FROM team_challenges tc
WHERE tc.event_challenge_id = sqlc.arg(event_challenge_id)
  AND (EXISTS (SELECT 1 FROM challenge_attempts a WHERE a.team_challenge_id = tc.id)
       OR EXISTS (SELECT 1 FROM team_challenge_hint_unlocks h WHERE h.team_challenge_id = tc.id)
       OR EXISTS (SELECT 1 FROM team_challenge_solves s WHERE s.team_challenge_id = tc.id));
