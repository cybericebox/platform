-- The "download my data" export. Every query is keyed on the caller's own user id and reads only that person's
-- rows; names of other people never leave (a team shows only its title).

-- name: ExportUserParticipations :many
SELECT e.id                                  AS event_id,
       e.name                                AS event_name,
       e.tag                                 AS event_tag,
       p.status,
       p.created_at,
       p.decided_at,
       p.invited,
       p.invited_to_team,
       p.invitation_sent_at,
       COALESCE(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name), '')::text AS team_name,
       COALESCE(it.name, '')::text           AS invited_team_name,
       p.team_role,
       COALESCE(t.captain_id = p.user_id, false)::boolean AS is_captain,
       COALESCE(p.pseudonym, '')::text       AS pseudonym
FROM event_participants p
         JOIN events e ON e.id = p.event_id
         LEFT JOIN event_teams t ON t.id = p.team_id
         LEFT JOIN event_teams it ON it.id = p.invited_team_id
WHERE p.user_id = $1
ORDER BY p.created_at, e.id;

-- name: ExportUserEventStaffRoles :many
SELECT e.id AS event_id, e.name AS event_name, h.role_key, h.granted_at
FROM access_holdings h
         JOIN events e ON e.id = h.event_id
WHERE h.user_id = $1
ORDER BY h.granted_at, e.id, h.role_key;

-- name: ExportUserFlagAttempts :many
SELECT a.id,
       e.id                                            AS event_id,
       e.name                                          AS event_name,
       COALESCE(event_team_public_name(t.individual, t.event_id, t.captain_id, t.name), '')::text AS team_name,
       COALESCE(ec.snapshot ->> 'name', '')::text      AS challenge_name,
       a.answer,
       a.correct,
       a.received_at,
       a.ip
FROM challenge_attempts a
         JOIN events e ON e.id = a.event_id
         LEFT JOIN event_teams t ON t.id = a.event_team_id
         LEFT JOIN team_challenges tc ON tc.id = a.team_challenge_id
         LEFT JOIN event_challenges ec ON ec.id = tc.event_challenge_id
WHERE a.user_id = $1
ORDER BY a.received_at, a.id
LIMIT 20000;

-- name: ExportUserFormAnswers :many
SELECT e.id AS event_id, e.name AS event_name, f.form_version_id, f.answers, f.submitted_at
FROM event_form_answers f
         JOIN events e ON e.id = f.event_id
WHERE f.user_id = $1
ORDER BY f.submitted_at, e.id;

-- name: ExportUserInbox :many
SELECT n.title, n.body, n.link, n.notification_type, n.category, n.created_at, n.read_at,
       COALESCE(e.name, '')::text AS event_name
FROM in_app_notifications n
         LEFT JOIN events e ON e.id = n.scope_event_id
WHERE n.user_id = $1
  AND n.surface = 'inbox'
ORDER BY n.created_at, n.id
LIMIT 5000;

-- name: ExportUserNotificationSettings :many
SELECT notification_type, channel, enabled
FROM notification_user_settings
WHERE user_id = $1
ORDER BY notification_type, channel;

-- name: ExportUserTheoryReads :many
SELECT e.id AS event_id, e.name AS event_name, COALESCE(ec.snapshot ->> 'name', '')::text AS challenge_name, r.read_at
FROM event_theory_reads r
         JOIN events e ON e.id = r.event_id
         JOIN event_challenges ec ON ec.id = r.event_challenge_id
WHERE r.user_id = $1
ORDER BY r.read_at, r.event_challenge_id
LIMIT 20000;

-- name: ExportUserFairPlayReports :many
-- What the person wrote and what they were answered, as their team page shows it; never the context or who answered.
SELECT e.id AS event_id, e.name AS event_name, r.kind, r.body, r.status, r.answer, r.answered_at, r.created_at
FROM fair_play_reports r
         JOIN events e ON e.id = r.event_id
WHERE r.author_id = $1
ORDER BY r.created_at, r.id
LIMIT 5000;

-- name: ExportUserFairPlayDecisions :many
-- The decisions the person was told of: about them, or about the team they are in (not about another person of it). Only
-- the outcome and the message the team got: no reason, no facts, no case.
SELECT e.id AS event_id, e.name AS event_name, d.kind, d.outcome, d.team_message, d.decided_at
FROM event_participants p
         JOIN fair_play_cases c ON c.event_id = p.event_id
         JOIN fair_play_case_decisions d ON d.case_id = c.id
         JOIN events e ON e.id = p.event_id
WHERE p.user_id = $1
  -- Told of: it had a message, or had one before it was erased (every outcome but "nothing", and every revision).
  AND (d.team_message <> '' OR (c.texts_erased_at IS NOT NULL AND (d.outcome <> 0 OR d.kind = 'revision')))
  AND (d.target_user_id = p.user_id
    OR (d.target_user_id IS NULL AND p.team_id = ANY (d.notify_team_ids) AND p.created_at <= d.decided_at))
ORDER BY d.decided_at, d.id
LIMIT 5000;
