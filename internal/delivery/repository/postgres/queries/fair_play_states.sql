-- Fair play, step 2 (migration 0278): the standing of a team and the reports of participants.

-- name: GetEventTeamStanding :one
-- The standing of one team, read by the single rule of task access.
SELECT suspended_at, excluded_at
FROM event_teams
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: SetEventTeamStanding :execrows
-- The standing a decision of the jury gives a team: suspended and excluded; an excluded team is hidden too (hidden_before keeps the flag
-- it had). The moderators team has no standing.
UPDATE event_teams
SET suspended_at            = sqlc.arg(suspended_at),
    excluded_at             = sqlc.arg(excluded_at),
    hidden                  = sqlc.arg(hidden),
    hidden_before_exclusion = sqlc.arg(hidden_before_exclusion),
    updated_at              = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND NOT moderators;

-- name: LockEventTeamForReport :one
-- Serialises the reports of one team, so the limit of open ones holds when two are sent at once.
SELECT id FROM event_teams WHERE id = sqlc.arg(team_id) AND event_id = sqlc.arg(event_id) FOR UPDATE;

-- name: CountOpenFairPlayReportsOfTeam :one
SELECT count(*)::int FROM fair_play_reports WHERE team_id = sqlc.arg(team_id) AND status = 'open';

-- name: CreateFairPlayReport :exec
INSERT INTO fair_play_reports (id, event_id, team_id, author_id, kind, challenge_id, case_id, body, context, created_at)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(team_id), sqlc.arg(author_id), sqlc.arg(kind), sqlc.arg(challenge_id),
        sqlc.arg(case_id), sqlc.arg(body), sqlc.arg(context), sqlc.arg(created_at));

-- name: ListFairPlayReports :many
SELECT r.id, r.team_id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name, r.kind, r.challenge_id,
       r.case_id, r.body, r.context, r.status, r.answer, r.answered_by, r.answered_at, r.opened_case_id, r.created_at
FROM fair_play_reports r
         JOIN event_teams t ON t.id = r.team_id
WHERE r.event_id = sqlc.arg(event_id)
  AND (sqlc.arg(kind)::text = '' OR r.kind = sqlc.arg(kind)::text)
  AND (sqlc.arg(status)::text = '' OR r.status = sqlc.arg(status)::text)
  AND (sqlc.arg(team_id)::uuid = '00000000-0000-0000-0000-000000000000'::uuid OR r.team_id = sqlc.arg(team_id)::uuid)
ORDER BY (r.status = 'open') DESC, r.created_at DESC, r.id
LIMIT sqlc.arg(row_limit);

-- name: GetFairPlayReport :one
SELECT r.id, r.team_id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS team_name, r.kind, r.challenge_id,
       r.case_id, r.body, r.context, r.status, r.answer, r.answered_by, r.answered_at, r.opened_case_id, r.created_at, r.author_id
FROM fair_play_reports r
         JOIN event_teams t ON t.id = r.team_id
WHERE r.id = sqlc.arg(id) AND r.event_id = sqlc.arg(event_id);

-- name: AnswerFairPlayReport :one
-- One answer; no row when it is answered already.
UPDATE fair_play_reports
SET status = 'answered', answer = sqlc.arg(answer), answered_by = sqlc.arg(answered_by), answered_at = sqlc.arg(now), team_notified_at = NULL
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND status = 'open'
RETURNING id;

-- name: LinkFairPlayReportCase :execrows
UPDATE fair_play_reports SET opened_case_id = sqlc.arg(case_id)
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id) AND opened_case_id IS NULL;

-- name: ListOwnFairPlayReports :many
-- What a team sent and what it was answered, for its own page.
SELECT id, kind, challenge_id, case_id, body, status, answer, answered_at, created_at
FROM fair_play_reports
WHERE event_id = sqlc.arg(event_id) AND team_id = sqlc.arg(team_id)
ORDER BY created_at DESC, id
LIMIT 50;

-- name: MarkFairPlayReportNotified :execrows
UPDATE fair_play_reports SET team_notified_at = sqlc.arg(now)
WHERE id = sqlc.arg(id) AND team_notified_at IS NULL AND status = 'answered';

-- name: MarkFairPlayCaseNotified :execrows
-- The message of a decision is queued once: the mark and the queueing are one transaction.
UPDATE fair_play_cases SET team_notified_at = sqlc.arg(now)
WHERE id = sqlc.arg(id) AND team_notified_at IS NULL AND team_message <> '';

-- name: GetFairPlayDecisionTargets :one
-- What the latest decision of a case acted on (a revision undoes it).
SELECT id, kind, outcome, annul_team_id, annul_challenge_id, annulled_attempts, target_team_id, target_user_id, restore, notify_team_ids
FROM fair_play_case_decisions
WHERE case_id = sqlc.arg(case_id)
ORDER BY decided_at DESC, id DESC
LIMIT 1;

-- name: EventChallengeInEvent :one
SELECT EXISTS (SELECT 1
               FROM event_challenges c
                        JOIN event_exercises ee ON ee.id = c.event_exercise_id
               WHERE c.id = sqlc.arg(challenge_id) AND ee.event_id = sqlc.arg(event_id))::boolean AS found;

-- name: GetLatestDecidedFairPlayCaseOfTeam :one
-- The latest decided case that concerns a team: what an appeal of the team is against.
SELECT c.id, c.decided_by
FROM fair_play_cases c
         JOIN fair_play_case_teams ct ON ct.case_id = c.id
WHERE c.event_id = sqlc.arg(event_id) AND ct.team_id = sqlc.arg(team_id) AND c.status = 'decided' AND c.team_message <> ''
ORDER BY c.decided_at DESC, c.id DESC
LIMIT 1;

-- name: ListEventJuryCandidates :many
-- The people who may hold a key at one event: every user with a grant at the event or at the platform, their own and through a group
-- (an archived group grants nothing). Which of them hold the key is decided by the authz evaluator, not here.
SELECT DISTINCT user_id
FROM (SELECT g.subject_id AS user_id
      FROM event_access_grants g
      WHERE g.event_id = @target_event::uuid AND g.subject_type = 'user'
      UNION ALL
      SELECT m.user_id
      FROM event_access_grants g
               JOIN access_group_members m ON m.group_id = g.subject_id
               JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
      WHERE g.event_id = @target_event::uuid AND g.subject_type = 'group'
      UNION ALL
      SELECT g.subject_id
      FROM access_grants g
      WHERE g.subject_type = 'user'
      UNION ALL
      SELECT m.user_id
      FROM access_grants g
               JOIN access_group_members m ON m.group_id = g.subject_id
               JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
      WHERE g.subject_type = 'group') c;
