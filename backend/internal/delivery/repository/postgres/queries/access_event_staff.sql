-- name: ListEventStaffGrants :many
-- Every grant at one event, a person's own and a group's, with who they are. Expired ones are included (flagged by the
-- caller); a group that is archived grants nothing but stays visible.
SELECT g.id,
       g.subject_type,
       g.subject_id,
       g.role_key,
       g.granted_by,
       g.granted_at,
       g.expires_at,
       g.reason,
       COALESCE(u.email, '')::text      AS email,
       COALESCE(u.first_name, '')::text AS first_name,
       COALESCE(u.last_name, '')::text  AS last_name,
       COALESCE(ag.name, '')::text      AS group_name,
       (ag.archived_at IS NOT NULL)::boolean AS group_archived
FROM event_access_grants g
         LEFT JOIN users u ON g.subject_type = 'user' AND u.id = g.subject_id
         LEFT JOIN access_groups ag ON g.subject_type = 'group' AND ag.id = g.subject_id
WHERE g.event_id = $1
ORDER BY g.granted_at, g.id
LIMIT 1000;

-- name: GetEventStaffGrant :one
SELECT id, subject_type, subject_id, role_key, granted_by, granted_at, expires_at, reason
FROM event_access_grants
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
FOR UPDATE;

-- name: InsertUserEventGrant :one
-- The grant of a role to a person at an event; a grant that exists keeps its row and takes the new end.
INSERT INTO event_access_grants (event_id, subject_type, subject_id, role_key, granted_by, expires_at, reason)
VALUES (sqlc.arg(event_id), 'user', sqlc.arg(user_id), sqlc.arg(role_key), sqlc.narg(granted_by), sqlc.narg(expires_at),
        sqlc.arg(reason))
ON CONFLICT (event_id, subject_type, subject_id, role_key) DO UPDATE SET expires_at = EXCLUDED.expires_at,
                                                                         reason     = EXCLUDED.reason,
                                                                         granted_by = EXCLUDED.granted_by,
                                                                         granted_at = now()
RETURNING id, (xmax = 0)::boolean AS inserted;

-- name: UpdateEventStaffGrantExpiry :execrows
UPDATE event_access_grants
SET expires_at = sqlc.narg(expires_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: DeleteEventStaffGrant :one
DELETE
FROM event_access_grants
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
RETURNING subject_type, subject_id, role_key;

-- name: HasLiveUserEventRole :one
-- Whether a person holds a role at an event through a grant of their own that is live now.
SELECT EXISTS (SELECT 1
               FROM event_access_grants g
               WHERE g.event_id = sqlc.arg(event_id)
                 AND g.subject_type = 'user'
                 AND g.subject_id = sqlc.arg(user_id)
                 AND g.role_key = sqlc.arg(role_key)
                 AND (g.expires_at IS NULL OR g.expires_at > now()))::boolean AS held;

-- name: LockEventStaff :exec
-- Serialises every change of the staff of one event (grant, change of the end, removal, claim of an invitation), so the
-- rules read the staff as the previous change left it. Held to the end of the transaction.
SELECT pg_advisory_xact_lock(hashtextextended('event-staff:' || sqlc.arg(event_id)::uuid::text, 0));

-- name: AccessUserVersion :one
-- The current access_version of a person: the caller of a request carries the version of the request's start.
SELECT access_version FROM users WHERE id = $1;

-- name: AccessUserByID :one
-- An account by its id: its status. Only the status and the id leave the use case.
SELECT id, status::text AS status
FROM users
WHERE id = $1
  AND deleted_at IS NULL;

-- name: IsActiveAccount :one
-- Whether the account is there, confirmed and not blocked or deleted: the only state in which a person's word still counts.
SELECT EXISTS (SELECT 1 FROM users WHERE id = $1 AND status = 'active' AND deleted_at IS NULL)::boolean AS active;

-- name: HasRecentStaffNotice :one
-- Whether the person was already told, within the window, that they hold this role at this event: a grant, a removal and a grant
-- again gives one notice, not three.
SELECT EXISTS (SELECT 1
               FROM signal_outbox s
               WHERE s.signal_type = 'event.manager.assigned'
                 AND s.occurred_at > now() - make_interval(secs => sqlc.arg(window_seconds)::double precision)
                 AND s.payload ->> 'scope_event_id' = sqlc.arg(event_id)::uuid::text
                 AND s.payload ->> 'subject_user_id' = sqlc.arg(user_id)::uuid::text
                 AND s.payload ->> 'manager_role' = sqlc.arg(manager_role)::text)::boolean AS told;

-- name: GetStaffEvent :one
SELECT id, tag, name FROM events WHERE id = $1;

-- name: AccessUserByEmail :one
-- An account by its normalised address: its id, status and whether it is gone. Only the status and the id leave the use case.
SELECT id, status::text AS status
FROM users
WHERE lower(email) = sqlc.arg(email)
  AND deleted_at IS NULL;

-- name: UpsertStaffInvitation :one
-- A second invitation for the same address, event and role renews the open one.
INSERT INTO event_staff_invitations (event_id, email, role_key, expires_at, invited_by, valid_until)
VALUES (sqlc.arg(event_id), sqlc.arg(email), sqlc.arg(role_key), sqlc.narg(expires_at), sqlc.narg(invited_by),
        sqlc.arg(valid_until))
ON CONFLICT (event_id, email, role_key) WHERE closed_at IS NULL DO UPDATE SET expires_at  = EXCLUDED.expires_at,
                                                                              invited_by  = EXCLUDED.invited_by,
                                                                              created_at  = now(),
                                                                              valid_until = EXCLUDED.valid_until,
                                                                              mailed_at   = NULL
RETURNING id;

-- name: ListOpenStaffInvitations :many
SELECT i.id, i.email, i.role_key, i.expires_at, i.invited_by, i.created_at, i.valid_until, i.mailed_at
FROM event_staff_invitations i
WHERE i.event_id = $1
  AND i.closed_at IS NULL
ORDER BY i.created_at, i.id
LIMIT 500;

-- name: GetStaffInvitation :one
SELECT id, event_id, email, role_key, expires_at, invited_by, created_at, valid_until, mailed_at, closed_at
FROM event_staff_invitations
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
FOR UPDATE;

-- name: MarkStaffInvitationMailed :exec
UPDATE event_staff_invitations
SET mailed_at = now()
WHERE id = $1;

-- name: CloseStaffInvitation :execrows
UPDATE event_staff_invitations
SET closed_at     = now(),
    closed_reason = sqlc.arg(reason),
    claimed_by    = sqlc.narg(claimed_by)
WHERE id = sqlc.arg(id)
  AND closed_at IS NULL;

-- name: ListClaimableStaffInvitations :many
-- The open, unexpired invitations that name the address of a confirmed (active) account: they become grants when that
-- person signs in. Read without a lock: the claim takes the lock of the event first and reads each row again under it (the
-- order of every change of the staff), and the events are taken in one order, so two claims never wait for each other.
SELECT i.id, i.event_id, i.email, i.role_key, i.expires_at, i.invited_by
FROM event_staff_invitations i
         JOIN users u ON lower(u.email) = i.email AND u.id = sqlc.arg(user_id) AND u.status = 'active' AND u.deleted_at IS NULL
WHERE i.closed_at IS NULL
  AND i.valid_until > now()
ORDER BY i.event_id, i.created_at, i.id
LIMIT 50;

-- name: UpdateStaffInvitationExpiry :execrows
UPDATE event_staff_invitations
SET expires_at = sqlc.narg(expires_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND closed_at IS NULL;

-- name: EventHasLiveJury :one
-- Whether the event has a jury that can decide: a live grant of the jury role to an active account, or to a group that is
-- not archived and has at least one active member. An empty group or a blocked person leaves nobody to decide, so the
-- organisers keep deciding until there is somebody.
SELECT (EXISTS (SELECT 1
                FROM event_access_grants g
                         JOIN users u ON u.id = g.subject_id AND u.status = 'active' AND u.deleted_at IS NULL
                WHERE g.event_id = $1
                  AND g.role_key = 'event_jury'
                  AND g.subject_type = 'user'
                  AND (g.expires_at IS NULL OR g.expires_at > now()))
    OR EXISTS (SELECT 1
               FROM event_access_grants g
                        JOIN access_groups ag ON ag.id = g.subject_id AND ag.archived_at IS NULL
                        JOIN access_group_members m ON m.group_id = ag.id
                        JOIN users u ON u.id = m.user_id AND u.status = 'active' AND u.deleted_at IS NULL
               WHERE g.event_id = $1
                 AND g.role_key = 'event_jury'
                 AND g.subject_type = 'group'
                 AND (g.expires_at IS NULL OR g.expires_at > now())))::boolean AS held;

-- name: StaffInvitationLimits :one
-- What the limits of the letters look at: how many invitations wait in the event (open, not past their days), whether this very
-- invitation (address and role) is one of them, when a letter was last tried for this address in this event, and how many
-- attempts were made at this address over all events in a day and at all addresses of this event in an hour. Attempts, not
-- invitations: a renewal or a withdrawn invitation does not take one away.
SELECT (SELECT count(*) FROM event_staff_invitations i WHERE i.event_id = sqlc.arg(event_id)::uuid AND i.closed_at IS NULL AND i.valid_until > now())::bigint AS waiting,
       EXISTS (SELECT 1 FROM event_staff_invitations i WHERE i.event_id = sqlc.arg(event_id)::uuid AND i.email = sqlc.arg(email)::text AND i.role_key = sqlc.arg(role_key)::text AND i.closed_at IS NULL AND i.valid_until > now())::boolean AS renews,
       coalesce((SELECT max(a.attempted_at) FROM event_staff_letter_attempts a WHERE a.event_id = sqlc.arg(event_id)::uuid AND a.email = sqlc.arg(email)::text), 'epoch'::timestamptz)::timestamptz AS last_attempt,
       (SELECT count(*) FROM event_staff_letter_attempts a WHERE a.email = sqlc.arg(email)::text AND a.attempted_at > now() - interval '24 hours')::bigint AS address_attempts,
       (SELECT count(*) FROM event_staff_letter_attempts a WHERE a.event_id = sqlc.arg(event_id)::uuid AND a.attempted_at > now() - interval '1 hour')::bigint AS event_attempts;

-- name: InsertStaffLetterAttempt :exec
INSERT INTO event_staff_letter_attempts (event_id, email) VALUES (sqlc.arg(event_id), sqlc.arg(email));

-- name: LockStaffAddress :exec
-- Serialises the attempts at one address over all events, so the count of a day is read as the previous attempt left it. Held to
-- the end of the transaction; taken after the lock of the event staff.
SELECT pg_advisory_xact_lock(hashtextextended('event-staff-address:' || sqlc.arg(email)::text, 0));
