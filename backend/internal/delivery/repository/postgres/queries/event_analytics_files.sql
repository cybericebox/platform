-- Event analytics, the tables of the archive of an event (docs/EVENT-ANALYTICS.md §6.8). Only the competing teams
-- count (event_team_visible). Who may read a column (names, e-mails, answers, form answers) is decided by the
-- caller: what it may not see it does not ask for or does not write.

-- name: ListEventFileParticipants :many
-- The approved participants of the competing teams.
SELECT p.user_id,
       COALESCE(event_participant_public_name(p.event_id, p.user_id), '')::text               AS name,
       person.email,
       p.team_id::uuid                                                                        AS team_id,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text           AS team_name
FROM event_participants p
JOIN users person ON person.id = p.user_id
JOIN event_teams t ON t.id = p.team_id
WHERE p.event_id = sqlc.arg(event_id) AND p.status = 2
  AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
ORDER BY 5, 2, p.user_id;

-- name: ListEventFileAttempts :many
-- Every answer of the competing teams with what was decided about it: read only for a reader of answers.
SELECT a.received_at,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text           AS team_name,
       COALESCE(event_participant_public_name(a.event_id, a.user_id), '')::text               AS name,
       COALESCE(ec.snapshot ->> 'name', '')::text                                             AS task_name,
       a.answer::text                                                                         AS answer,
       a.effective_correct,
       a.decision::integer                                                                    AS decision,
       a.decision_reason::text                                                                AS decision_reason,
       a.decided_at::timestamptz                                                              AS decided_at
FROM effective_challenge_attempts a
JOIN event_teams t ON t.id = a.event_team_id
JOIN team_challenges tc ON tc.id = a.team_challenge_id
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
WHERE a.event_id = sqlc.arg(event_id)
  AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
ORDER BY a.received_at, a.id
LIMIT sqlc.arg(row_limit);

-- name: ListEventFileHints :many
SELECT h.unlocked_at,
       event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text           AS team_name,
       COALESCE(event_participant_public_name(h.event_id, h.unlocked_by), '')::text           AS name,
       COALESCE(ec.snapshot ->> 'name', '')::text                                             AS task_name,
       h.cost::bigint                                                                         AS cost
FROM team_challenge_hint_unlocks h
JOIN event_teams t ON t.id = h.event_team_id
JOIN event_challenges ec ON ec.id = h.event_challenge_id
WHERE h.event_id = sqlc.arg(event_id)
  AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
ORDER BY h.unlocked_at, t.id;

-- name: ListEventFileFormAnswers :many
-- The latest registration answers of every participant of a competing team, with who gave them.
SELECT DISTINCT ON (a.user_id) a.user_id, a.form_version_id, a.answers
FROM event_form_answers a
JOIN event_form_versions v ON v.id = a.form_version_id
JOIN event_forms f ON f.id = v.form_id
WHERE a.event_id = sqlc.arg(event_id) AND f.purpose = 'registration'
ORDER BY a.user_id, a.submitted_at DESC;
