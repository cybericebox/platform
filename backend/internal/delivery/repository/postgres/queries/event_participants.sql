-- name: UpsertEventParticipant :one
-- Join creates the row; a conflicting (event,user) row is left untouched and
-- returned (the use case decides whether that is ErrAlreadyParticipant).
INSERT INTO event_participants (event_id, user_id, status, created_at, decided_at, decided_by)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (event_id, user_id) DO NOTHING
RETURNING *;

-- name: GetEventParticipant :one
SELECT *
FROM event_participants
WHERE event_id = $1
  AND user_id = $2;

-- name: InviteEventParticipant :one
INSERT INTO event_participants (event_id, user_id, status, created_at, invited_by, invited, invited_team_id, invited_to_team)
VALUES (sqlc.arg(event_id), sqlc.arg(user_id), 1, sqlc.arg(created_at), sqlc.arg(invited_by), true,
        sqlc.narg(invited_team_id)::uuid, sqlc.narg(invited_team_id)::uuid IS NOT NULL)
ON CONFLICT (event_id, user_id) DO NOTHING
RETURNING *;

-- name: ReaddEventParticipant :one
-- The organiser adds again somebody who was removed, was refused or left: the row is pending once more, like a new one, and the
-- ordinary addition seats it. What the person has done stays (answers, attempts, the agreement with the rules). No row for a
-- person the jury excluded: only a revision of that decision brings them back.
UPDATE event_participants p
SET status                        = 1,
    invited                       = true,
    invited_by                    = sqlc.arg(invited_by),
    invited_team_id               = sqlc.narg(invited_team_id)::uuid,
    invited_to_team               = sqlc.narg(invited_team_id)::uuid IS NOT NULL,
    decided_at                    = NULL,
    decided_by                    = NULL,
    invitation_sent_at            = NULL,
    invitation_expired_notified_at = NULL,
    team_id                       = NULL,
    team_role                     = NULL
WHERE p.event_id = sqlc.arg(event_id)
  AND p.user_id = sqlc.arg(user_id)
  AND p.status = 3
  AND NOT EXISTS (SELECT 1
                  FROM (SELECT DISTINCT ON (d.case_id) d.outcome, d.target_user_id
                        FROM fair_play_case_decisions d
                                 JOIN fair_play_cases c ON c.id = d.case_id
                        WHERE c.event_id = sqlc.arg(event_id)
                        ORDER BY d.case_id, d.decided_at DESC, d.id DESC) latest
                  WHERE latest.outcome = 5
                    AND latest.target_user_id = sqlc.arg(user_id))
RETURNING p.*;

-- name: UpdateEventParticipant :execrows
UPDATE event_participants
SET status     = $3,
    decided_at = $4,
    decided_by = $5
WHERE event_id = $1
  AND user_id = $2
  AND status = 1;

-- name: RemoveEventParticipantFromEvent :execrows
-- Leaving the event: an approved participant becomes rejected and loses the team.
UPDATE event_participants
SET status     = 3,
    decided_at = sqlc.arg(decided_at),
    team_id    = NULL,
    team_role  = NULL
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND status = 2;

-- name: AssignEventParticipantTeam :execrows
-- Only an approved, currently unassigned participant may enter a team.
UPDATE event_participants
SET team_id   = sqlc.arg(team_id),
    team_role = sqlc.arg(team_role)
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND status = 2
  AND team_id IS NULL;

-- name: ClearEventParticipantTeam :execrows
-- A member may only be detached from the exact current team selected by the
-- use case. Captains need an explicit transfer or disband operation instead.
UPDATE event_participants
SET team_id = NULL,
    team_role = NULL
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND team_id = sqlc.arg(team_id)
  AND team_role = 1;

-- name: MoveEventParticipantTeam :execrows
-- A moderator moves a non-captain member from the exact current team to another one.
UPDATE event_participants
SET team_id = sqlc.arg(to_team_id)
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND team_id = sqlc.arg(from_team_id)
  AND team_role = 1
  AND status = 2;

-- name: SetEventParticipantTeamRole :execrows
UPDATE event_participants
SET team_role = sqlc.arg(team_role)
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND team_id = sqlc.arg(team_id);

-- name: ListEventParticipantsDetailed :many
-- Moderation list: one query for the page including profile, pseudonym and
-- team names (no per-row lookups). status_filter < 0 means "any status";
-- kind '' means any, otherwise participants | applications | invitations.
-- search '' means no text filter; otherwise it matches name, email or pseudonym.
-- field_filters is a JSON array of answer filters (event_answer_matches).
SELECT participant.*,
       event_shown_name(participant.event_id, participant.user_id, person.first_name)::text AS first_name,
       event_shown_name(participant.event_id, participant.user_id, person.last_name)::text AS last_name,
       person.email,
       event_participant_public_name(participant.event_id, participant.user_id)::text AS display_name,
       COALESCE(team.hidden, false)::boolean                                            AS team_hidden,
       COALESCE(event_team_public_name(team.individual, team.event_id, team.captain_id, team.name), '')::text AS team_name,
       COALESCE(invited_team.name, '')::text                                            AS invited_team_name,
       presence.last_seen_at                                                            AS last_seen_at,
       COALESCE(lab.at, 'epoch'::timestamptz)::timestamptz AS last_lab_at,
       COALESCE(mail.state, '')::text                                                   AS invitation_mail,
       COALESCE(participant.status = 2 AND team.captain_id = participant.user_id, false)::boolean AS captain
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
         LEFT JOIN event_teams team ON team.id = participant.team_id
         LEFT JOIN event_teams invited_team ON invited_team.id = participant.invited_team_id
         LEFT JOIN event_participant_presence presence ON presence.event_id = participant.event_id AND presence.user_id = participant.user_id
         CROSS JOIN LATERAL (SELECT event_user_last_lab_at(participant.event_id, participant.user_id) AS at) lab
         -- What became of the invitation mail of a pending invitation: the newest dispatch of an invitation to
         -- this person in this event and the state of its email target. accepted = our mail server took it
         -- (nothing says it reached the mailbox: no delivery or bounce notice is read); failed = it was refused or
         -- gave up; deferred = held back (limits); waiting = still queued or being sent; none = no mail was queued, or the
         -- sending ended without an email target (the channel is off); unknown = the participant row says a mail was queued
         -- but its dispatch is gone (the retention period of dispatches is shorter than an invitation lives).
         LEFT JOIN LATERAL (SELECT CASE WHEN d.id IS NULL THEN CASE WHEN participant.invitation_sent_at IS NULL THEN 'none' ELSE 'unknown' END
                                        WHEN t.status = 'done' THEN 'accepted'
                                        WHEN t.status = 'error' THEN 'failed'
                                        WHEN t.status = 'deferred' THEN 'deferred'
                                        WHEN t.status = 'skipped' THEN 'skipped'
                                        WHEN d.status = 'done' THEN 'none'
                                        ELSE 'waiting' END AS state
                            FROM (SELECT 1) one
                                     LEFT JOIN LATERAL (SELECT nd.id, nd.status
                                                        FROM notification_dispatches nd
                                                        WHERE nd.scope_event_id = participant.event_id
                                                          AND nd.recipient_user_id = participant.user_id
                                                          AND nd.notification_type IN ('participant.invitation.sent', 'participant.team_invitation.sent')
                                                        ORDER BY nd.created_at DESC
                                                        LIMIT 1) d ON true
                                     LEFT JOIN notification_dispatch_targets t ON t.dispatch_id = d.id AND t.channel = 'email') mail
                   ON event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)
WHERE participant.event_id = sqlc.arg(event_id)::uuid
  AND (coalesce(cardinality(sqlc.arg(status_filters)::int[]), 0) = 0 OR participant.status = ANY (sqlc.arg(status_filters)::int[]))
  AND (sqlc.arg(kind)::text = ''
    OR (sqlc.arg(kind)::text = 'participants' AND participant.status = 2)
    OR (sqlc.arg(kind)::text = 'applications' AND NOT participant.invited AND participant.status IN (1, 3))
    OR (sqlc.arg(kind)::text = 'invitations' AND event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
  AND (sqlc.arg(search)::text = ''
    -- An observer (hide_emails) does not see the addresses in full, so does not find people by them.
    OR (NOT sqlc.arg(hide_emails)::boolean AND person.email ILIKE '%' || sqlc.arg(search)::text || '%')
    OR (NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))
        AND concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name)) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR COALESCE(participant.pseudonym, '') ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (jsonb_array_length(sqlc.arg(field_filters)::jsonb) = 0
    OR event_answers_match_all(event_registration_answers(participant.event_id, participant.user_id), sqlc.arg(field_filters)::jsonb))
  AND (participant.created_at, participant.user_id) <
      (sqlc.arg(cursor_created_at)::timestamptz, sqlc.arg(cursor_id)::uuid)
ORDER BY participant.created_at DESC, participant.user_id DESC
LIMIT sqlc.arg(limit_val);

-- name: CountEventParticipants :one
-- Mirrors ListEventParticipantsDetailed's status, kind, search and field filters.
SELECT count(*)
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
WHERE participant.event_id = sqlc.arg(event_id)::uuid
  AND (coalesce(cardinality(sqlc.arg(status_filters)::int[]), 0) = 0 OR participant.status = ANY (sqlc.arg(status_filters)::int[]))
  AND (sqlc.arg(kind)::text = ''
    OR (sqlc.arg(kind)::text = 'participants' AND participant.status = 2)
    OR (sqlc.arg(kind)::text = 'applications' AND NOT participant.invited AND participant.status IN (1, 3))
    OR (sqlc.arg(kind)::text = 'invitations' AND event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
  AND (sqlc.arg(search)::text = ''
    -- An observer (hide_emails) does not see the addresses in full, so does not find people by them.
    OR (NOT sqlc.arg(hide_emails)::boolean AND person.email ILIKE '%' || sqlc.arg(search)::text || '%')
    OR (NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))
        AND concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name)) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR COALESCE(participant.pseudonym, '') ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (jsonb_array_length(sqlc.arg(field_filters)::jsonb) = 0
    OR event_answers_match_all(event_registration_answers(participant.event_id, participant.user_id), sqlc.arg(field_filters)::jsonb));

-- name: CountEventParticipantKinds :one
-- Tab counters: applications count only undecided requests.
-- not_registered: pending invitations whose account was never set up; mail_failed: pending invitations whose mail failed
-- (the same state the list shows as InvitationMail).
SELECT count(*) FILTER (WHERE participant.status = 2)                                              AS participants,
       count(*) FILTER (WHERE NOT participant.invited AND participant.status = 1)                  AS applications,
       count(*) FILTER (WHERE event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))                      AS invitations,
       count(*) FILTER (WHERE event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at) AND person.status = 'incomplete') AS not_registered,
       count(*) FILTER (WHERE mail.state = 'failed')                                               AS mail_failed
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
         -- What became of the invitation mail of a pending invitation: the newest dispatch of an invitation to
         -- this person in this event and the state of its email target. accepted = our mail server took it
         -- (nothing says it reached the mailbox: no delivery or bounce notice is read); failed = it was refused or
         -- gave up; deferred = held back (limits); waiting = still queued or being sent; none = no mail was queued, or the
         -- sending ended without an email target (the channel is off); unknown = the participant row says a mail was queued
         -- but its dispatch is gone (the retention period of dispatches is shorter than an invitation lives).
         LEFT JOIN LATERAL (SELECT CASE WHEN d.id IS NULL THEN CASE WHEN participant.invitation_sent_at IS NULL THEN 'none' ELSE 'unknown' END
                                        WHEN t.status = 'done' THEN 'accepted'
                                        WHEN t.status = 'error' THEN 'failed'
                                        WHEN t.status = 'deferred' THEN 'deferred'
                                        WHEN t.status = 'skipped' THEN 'skipped'
                                        WHEN d.status = 'done' THEN 'none'
                                        ELSE 'waiting' END AS state
                            FROM (SELECT 1) one
                                     LEFT JOIN LATERAL (SELECT nd.id, nd.status
                                                        FROM notification_dispatches nd
                                                        WHERE nd.scope_event_id = participant.event_id
                                                          AND nd.recipient_user_id = participant.user_id
                                                          AND nd.notification_type IN ('participant.invitation.sent', 'participant.team_invitation.sent')
                                                        ORDER BY nd.created_at DESC
                                                        LIMIT 1) d ON true
                                     LEFT JOIN notification_dispatch_targets t ON t.dispatch_id = d.id AND t.channel = 'email') mail
                   ON event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)
WHERE participant.event_id = sqlc.arg(event_id)::uuid;

-- name: SetEventParticipantPseudonym :execrows
-- A pseudonym that spells another participant's real name (case and spacing
-- aside) is refused (0 rows), so it cannot pass for that person. Clearing
-- always works.
UPDATE event_participants
SET pseudonym = sqlc.narg(pseudonym)
WHERE event_participants.event_id = sqlc.arg(event_id)
  AND event_participants.user_id = sqlc.arg(user_id)
  AND (sqlc.narg(pseudonym)::text IS NULL
    OR NOT EXISTS (SELECT 1
                   FROM event_participants other
                   JOIN users person ON person.id = other.user_id
                   WHERE other.event_id = sqlc.arg(event_id)
                     AND other.user_id <> sqlc.arg(user_id)
                     AND lower(regexp_replace(btrim(concat_ws(' ', person.first_name, person.last_name)), '\s+', ' ', 'g'))
                         = lower(regexp_replace(btrim(sqlc.narg(pseudonym)::text), '\s+', ' ', 'g'))));

-- name: DeleteEventParticipantInvitation :execrows
-- Revoke/decline: only a person added and not answered yet disappears.
DELETE
FROM event_participants
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND event_participant_unanswered(invited, status, confirmed_at);

-- name: MarkEventParticipantInvitationSent :execrows
UPDATE event_participants
SET invitation_sent_at = sqlc.arg(sent_at)
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND event_participant_unanswered(invited, status, confirmed_at);

-- name: MarkEventParticipantConfirmed :execrows
-- The first time an approved participant agreed with the rules (or came in, when there are none).
UPDATE event_participants
SET confirmed_at = sqlc.arg(confirmed_at)
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND status = 2
  AND confirmed_at IS NULL;

-- name: CountPendingTeamInvitations :one
SELECT count(*)
FROM event_participants
WHERE event_id = sqlc.arg(event_id)
  AND invited_team_id = sqlc.arg(team_id)
  AND invited
  AND status = 1;

-- name: ListEventTeamMembers :many
SELECT participant.team_id::uuid AS team_id,
       participant.user_id,
       participant.team_role,
       participant.pseudonym,
       event_shown_name(participant.event_id, participant.user_id, person.first_name)::text AS first_name,
       event_shown_name(participant.event_id, participant.user_id, person.last_name)::text AS last_name,
       person.email,
       presence.last_seen_at                                                           AS last_seen_at,
       COALESCE(lab.at, 'epoch'::timestamptz)::timestamptz AS last_lab_at
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
         LEFT JOIN event_participant_presence presence ON presence.event_id = participant.event_id AND presence.user_id = participant.user_id
         CROSS JOIN LATERAL (SELECT event_user_last_lab_at(participant.event_id, participant.user_id) AS at) lab
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.team_id = ANY (sqlc.arg(team_ids)::uuid[])
ORDER BY participant.team_role ASC, person.first_name ASC, person.last_name ASC, participant.user_id ASC;

-- name: ListPendingTeamInvitations :many
SELECT participant.invited_team_id::uuid AS team_id,
       participant.user_id,
       participant.created_at,
       participant.invitation_sent_at,
       event_shown_name(participant.event_id, participant.user_id, person.first_name)::text AS first_name,
       event_shown_name(participant.event_id, participant.user_id, person.last_name)::text AS last_name,
       person.email
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.invited
  AND participant.status = 1
  AND participant.invited_team_id = ANY (sqlc.arg(team_ids)::uuid[])
ORDER BY participant.created_at ASC, participant.user_id ASC;

-- name: GetEventParticipantProfile :one
SELECT participant.pseudonym,
       person.first_name,
       person.last_name,
       event_participant_public_name(participant.event_id, participant.user_id)::text AS display_name
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.user_id = sqlc.arg(user_id);

-- name: ListOwnTeamMembers :many
-- The caller's team roster with each member's public name (pseudonym when
-- allowed and set, else the real name). Captain first, then by name.
SELECT participant.user_id,
       participant.team_role,
       event_participant_public_name(participant.event_id, participant.user_id)::text AS display_name
FROM event_participants participant
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.team_id = sqlc.arg(team_id)::uuid
ORDER BY participant.team_role ASC, display_name ASC, participant.user_id ASC;

-- name: ListOwnTeamPendingInvitees :many
-- Invitees of one team who have not accepted yet, shown to the team's members
-- under the same public name rule as members.
SELECT participant.user_id,
       event_participant_public_name(participant.event_id, participant.user_id)::text AS display_name
FROM event_participants participant
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.invited
  AND participant.status = 1
  AND participant.invited_team_id = sqlc.arg(team_id)::uuid
ORDER BY display_name ASC, participant.user_id ASC;

-- name: SetEventParticipantInvitedTeam :execrows
-- Moves a still pending event invitation to a team (moderator team builder).
UPDATE event_participants
SET invited_team_id = sqlc.arg(team_id)::uuid,
    invited_to_team = true
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND invited
  AND status = 1;

-- name: ListEventParticipantsTable :many
-- Manage table (offset mode): every column can filter and sort. A row is
-- matched as a document of its standard columns ("@name", "@status", …)
-- over its latest registration answers (loaded only when with_answers);
-- filters is a JSON array for event_answers_match_all and sort_key is a
-- document key sorted by event_list_sort_value.
SELECT participant.*,
       event_shown_name(participant.event_id, participant.user_id, person.first_name)::text AS first_name,
       event_shown_name(participant.event_id, participant.user_id, person.last_name)::text AS last_name,
       person.email,
       event_participant_public_name(participant.event_id, participant.user_id)::text AS display_name,
       COALESCE(team.hidden, false)::boolean                                            AS team_hidden,
       COALESCE(event_team_public_name(team.individual, team.event_id, team.captain_id, team.name), '')::text AS team_name,
       COALESCE(invited_team.name, '')::text                                            AS invited_team_name,
       presence.last_seen_at                                                            AS last_seen_at,
       COALESCE(lab.at, 'epoch'::timestamptz)::timestamptz AS last_lab_at,
       COALESCE(mail.state, '')::text                                                   AS invitation_mail,
       COALESCE(participant.status = 2 AND team.captain_id = participant.user_id, false)::boolean AS captain
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
         LEFT JOIN event_teams team ON team.id = participant.team_id
         LEFT JOIN event_teams invited_team ON invited_team.id = participant.invited_team_id
         LEFT JOIN event_participant_presence presence ON presence.event_id = participant.event_id AND presence.user_id = participant.user_id
         CROSS JOIN LATERAL (SELECT event_user_last_lab_at(participant.event_id, participant.user_id) AS at) lab
         -- What became of the invitation mail of a pending invitation: the newest dispatch of an invitation to
         -- this person in this event and the state of its email target. accepted = our mail server took it
         -- (nothing says it reached the mailbox: no delivery or bounce notice is read); failed = it was refused or
         -- gave up; deferred = held back (limits); waiting = still queued or being sent; none = no mail was queued, or the
         -- sending ended without an email target (the channel is off); unknown = the participant row says a mail was queued
         -- but its dispatch is gone (the retention period of dispatches is shorter than an invitation lives).
         LEFT JOIN LATERAL (SELECT CASE WHEN d.id IS NULL THEN CASE WHEN participant.invitation_sent_at IS NULL THEN 'none' ELSE 'unknown' END
                                        WHEN t.status = 'done' THEN 'accepted'
                                        WHEN t.status = 'error' THEN 'failed'
                                        WHEN t.status = 'deferred' THEN 'deferred'
                                        WHEN t.status = 'skipped' THEN 'skipped'
                                        WHEN d.status = 'done' THEN 'none'
                                        ELSE 'waiting' END AS state
                            FROM (SELECT 1) one
                                     LEFT JOIN LATERAL (SELECT nd.id, nd.status
                                                        FROM notification_dispatches nd
                                                        WHERE nd.scope_event_id = participant.event_id
                                                          AND nd.recipient_user_id = participant.user_id
                                                          AND nd.notification_type IN ('participant.invitation.sent', 'participant.team_invitation.sent')
                                                        ORDER BY nd.created_at DESC
                                                        LIMIT 1) d ON true
                                     LEFT JOIN notification_dispatch_targets t ON t.dispatch_id = d.id AND t.channel = 'email') mail
                   ON event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)
         -- The address as the caller sees it: masked like dispatch.MaskEmail for an observer (hide_emails), so the
         -- columns that hold it filter and sort by what the screen shows.
         CROSS JOIN LATERAL (SELECT CASE
                                        WHEN sqlc.arg(hide_emails)::boolean
                                            THEN event_mask_email(person.email)
                                        ELSE person.email END AS value) listed_email
         CROSS JOIN LATERAL (SELECT CASE
                                        WHEN sqlc.arg(with_answers)::boolean
                                            THEN COALESCE(event_registration_answers(participant.event_id, participant.user_id), '{}'::jsonb)
                                        ELSE '{}'::jsonb END
                                    || jsonb_build_object(
                                        -- A pending invitation is known by the address the organizer typed only:
                                        -- the profile name of an invited account is not theirs to search or sort by.
                                        '@name', CASE WHEN event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at) THEN listed_email.value
                                                      ELSE COALESCE(NULLIF(btrim(concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name))), ''),
                                                                    NULLIF(event_participant_public_name(participant.event_id, participant.user_id), ''),
                                                                    listed_email.value) END,
                                        '@email', listed_email.value,
                                        '@pseudonym', participant.pseudonym,
                                        '@status', participant.status::text,
                                        '@invitation', CASE WHEN participant.invitation_sent_at IS NULL THEN 'notSent' ELSE 'sent' END,
                                        '@team', CASE
                                                     WHEN participant.invited AND participant.status = 1
                                                         THEN COALESCE(participant.invited_team_id::text, 'none')
                                                     ELSE COALESCE(participant.team_id::text, 'none') END,
                                        '@teamName', CASE
                                                         WHEN participant.invited AND participant.status = 1 THEN invited_team.name
                                                         ELSE event_team_public_name(team.individual, team.event_id, team.captain_id, team.name) END,
                                        '@missing', participant.fields_missing > 0,
                                        '@date', participant.created_at,
                                        '@lastSeen', presence.last_seen_at,
                                        '@lastLab', lab.at,
                                        -- The page of people filters by what a person is, by having a team, and by
                                        -- «needs attention»: an application, an invitation whose letter did not go or
                                        -- that waits for more than a day, a team that is short of people.
                                        '@state', CASE WHEN participant.status = 2 THEN 'member'
                                                       WHEN event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at) THEN 'invited'
                                                       ELSE 'application' END,
                                        '@inTeam', CASE WHEN (CASE WHEN participant.invited AND participant.status = 1
                                                                      THEN participant.invited_team_id
                                                                  ELSE participant.team_id END) IS NULL THEN 'none' ELSE 'in' END,
                                        '@attention', (participant.status <> 2 AND NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
                                            OR (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)
                                                AND (participant.invitation_sent_at IS NULL
                                                    OR participant.invitation_sent_at < now() - interval '24 hours'
                                                    OR EXISTS (SELECT 1
                                                               FROM notification_dispatches nd
                                                                        JOIN notification_dispatch_targets target ON target.dispatch_id = nd.id AND target.channel = 'email'
                                                               WHERE nd.scope_event_id = participant.event_id
                                                                 AND nd.recipient_user_id = participant.user_id
                                                                 AND nd.notification_type IN ('participant.invitation.sent', 'participant.team_invitation.sent')
                                                                 AND target.status = 'error')))
                                            OR EXISTS (SELECT 1
                                                       FROM event_teams short
                                                       WHERE short.id = CASE WHEN participant.invited AND participant.status = 1
                                                                                 THEN participant.invited_team_id
                                                                             ELSE participant.team_id END
                                                         AND NOT short.admitted_manually
                                                         AND NOT event_team_admitted(short.event_id, short.individual, short.admitted_manually,
                                                                                     short.admission_locked, short.member_count))) AS doc) listed
WHERE participant.event_id = sqlc.arg(event_id)::uuid
  AND (coalesce(cardinality(sqlc.arg(status_filters)::int[]), 0) = 0 OR participant.status = ANY (sqlc.arg(status_filters)::int[]))
  AND (sqlc.arg(kind)::text = ''
    OR (sqlc.arg(kind)::text = 'participants' AND participant.status = 2)
    OR (sqlc.arg(kind)::text = 'applications' AND NOT participant.invited AND participant.status IN (1, 3))
    OR (sqlc.arg(kind)::text = 'invitations' AND event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
  AND (sqlc.arg(search)::text = ''
    -- An observer (hide_emails) does not see the addresses in full, so does not find people by them.
    OR (NOT sqlc.arg(hide_emails)::boolean AND person.email ILIKE '%' || sqlc.arg(search)::text || '%')
    OR (NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))
        AND concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name)) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR COALESCE(participant.pseudonym, '') ILIKE '%' || sqlc.arg(search)::text || '%'
    OR COALESCE(listed.doc ->> '@teamName', '') ILIKE '%' || sqlc.arg(search)::text || '%')
  AND event_answers_match_all(listed.doc, sqlc.arg(filters)::jsonb)
ORDER BY CASE WHEN sqlc.arg(sort_dir)::text = 'asc' THEN event_list_sort_value(listed.doc, sqlc.arg(sort_key)::text) END ASC NULLS LAST,
         CASE WHEN sqlc.arg(sort_dir)::text = 'desc' THEN event_list_sort_value(listed.doc, sqlc.arg(sort_key)::text) END DESC NULLS LAST,
         participant.created_at DESC, participant.user_id DESC
LIMIT sqlc.arg(limit_val) OFFSET sqlc.arg(offset_val);

-- name: CountEventParticipantsTable :one
-- Mirrors ListEventParticipantsTable's filters.
SELECT count(*)
FROM event_participants participant
         JOIN users person ON person.id = participant.user_id
         LEFT JOIN event_teams team ON team.id = participant.team_id
         LEFT JOIN event_teams invited_team ON invited_team.id = participant.invited_team_id
         LEFT JOIN event_participant_presence presence ON presence.event_id = participant.event_id AND presence.user_id = participant.user_id
         CROSS JOIN LATERAL (SELECT event_user_last_lab_at(participant.event_id, participant.user_id) AS at) lab
         -- The address as the caller sees it: masked like dispatch.MaskEmail for an observer (hide_emails), so the
         -- columns that hold it filter and sort by what the screen shows.
         CROSS JOIN LATERAL (SELECT CASE
                                        WHEN sqlc.arg(hide_emails)::boolean
                                            THEN event_mask_email(person.email)
                                        ELSE person.email END AS value) listed_email
         CROSS JOIN LATERAL (SELECT CASE
                                        WHEN sqlc.arg(with_answers)::boolean
                                            THEN COALESCE(event_registration_answers(participant.event_id, participant.user_id), '{}'::jsonb)
                                        ELSE '{}'::jsonb END
                                    || jsonb_build_object(
                                        -- A pending invitation is known by the address the organizer typed only:
                                        -- the profile name of an invited account is not theirs to search or sort by.
                                        '@name', CASE WHEN event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at) THEN listed_email.value
                                                      ELSE COALESCE(NULLIF(btrim(concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name))), ''),
                                                                    NULLIF(event_participant_public_name(participant.event_id, participant.user_id), ''),
                                                                    listed_email.value) END,
                                        '@email', listed_email.value,
                                        '@pseudonym', participant.pseudonym,
                                        '@status', participant.status::text,
                                        '@invitation', CASE WHEN participant.invitation_sent_at IS NULL THEN 'notSent' ELSE 'sent' END,
                                        '@team', CASE
                                                     WHEN participant.invited AND participant.status = 1
                                                         THEN COALESCE(participant.invited_team_id::text, 'none')
                                                     ELSE COALESCE(participant.team_id::text, 'none') END,
                                        '@teamName', CASE
                                                         WHEN participant.invited AND participant.status = 1 THEN invited_team.name
                                                         ELSE event_team_public_name(team.individual, team.event_id, team.captain_id, team.name) END,
                                        '@missing', participant.fields_missing > 0,
                                        '@date', participant.created_at,
                                        '@lastSeen', presence.last_seen_at,
                                        '@lastLab', lab.at,
                                        -- The page of people filters by what a person is, by having a team, and by
                                        -- «needs attention»: an application, an invitation whose letter did not go or
                                        -- that waits for more than a day, a team that is short of people.
                                        '@state', CASE WHEN participant.status = 2 THEN 'member'
                                                       WHEN event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at) THEN 'invited'
                                                       ELSE 'application' END,
                                        '@inTeam', CASE WHEN (CASE WHEN participant.invited AND participant.status = 1
                                                                      THEN participant.invited_team_id
                                                                  ELSE participant.team_id END) IS NULL THEN 'none' ELSE 'in' END,
                                        '@attention', (participant.status <> 2 AND NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
                                            OR (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)
                                                AND (participant.invitation_sent_at IS NULL
                                                    OR participant.invitation_sent_at < now() - interval '24 hours'
                                                    OR EXISTS (SELECT 1
                                                               FROM notification_dispatches nd
                                                                        JOIN notification_dispatch_targets target ON target.dispatch_id = nd.id AND target.channel = 'email'
                                                               WHERE nd.scope_event_id = participant.event_id
                                                                 AND nd.recipient_user_id = participant.user_id
                                                                 AND nd.notification_type IN ('participant.invitation.sent', 'participant.team_invitation.sent')
                                                                 AND target.status = 'error')))
                                            OR EXISTS (SELECT 1
                                                       FROM event_teams short
                                                       WHERE short.id = CASE WHEN participant.invited AND participant.status = 1
                                                                                 THEN participant.invited_team_id
                                                                             ELSE participant.team_id END
                                                         AND NOT short.admitted_manually
                                                         AND NOT event_team_admitted(short.event_id, short.individual, short.admitted_manually,
                                                                                     short.admission_locked, short.member_count))) AS doc) listed
WHERE participant.event_id = sqlc.arg(event_id)::uuid
  AND (coalesce(cardinality(sqlc.arg(status_filters)::int[]), 0) = 0 OR participant.status = ANY (sqlc.arg(status_filters)::int[]))
  AND (sqlc.arg(kind)::text = ''
    OR (sqlc.arg(kind)::text = 'participants' AND participant.status = 2)
    OR (sqlc.arg(kind)::text = 'applications' AND NOT participant.invited AND participant.status IN (1, 3))
    OR (sqlc.arg(kind)::text = 'invitations' AND event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at)))
  AND (sqlc.arg(search)::text = ''
    -- An observer (hide_emails) does not see the addresses in full, so does not find people by them.
    OR (NOT sqlc.arg(hide_emails)::boolean AND person.email ILIKE '%' || sqlc.arg(search)::text || '%')
    OR (NOT (event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))
        AND concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name)) ILIKE '%' || sqlc.arg(search)::text || '%')
    OR COALESCE(participant.pseudonym, '') ILIKE '%' || sqlc.arg(search)::text || '%'
    OR COALESCE(listed.doc ->> '@teamName', '') ILIKE '%' || sqlc.arg(search)::text || '%')
  AND event_answers_match_all(listed.doc, sqlc.arg(filters)::jsonb);

-- name: CountEventParticipantRowsOfUser :one
-- Every event row of the user (any status): an unclaimed account left without any is an orphan.
SELECT count(*)
FROM event_participants
WHERE user_id = sqlc.arg(user_id);

-- name: ReinstateEventParticipant :execrows
-- A revision of a decision of the jury brings an excluded (rejected) participant back as approved, without a team.
UPDATE event_participants
SET status     = 2,
    decided_at = sqlc.arg(decided_at),
    decided_by = sqlc.arg(decided_by),
    team_id    = NULL,
    team_role  = NULL
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id)
  AND status = 3;
