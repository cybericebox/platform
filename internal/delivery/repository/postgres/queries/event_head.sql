-- The head of an event: the grant event_owner, one per event.

-- name: SetEventHeadRow :exec
-- The caller removes the former owner first: a second owner is refused by the index.
WITH gone AS (
    DELETE FROM event_access_grants
        WHERE event_access_grants.event_id = sqlc.arg(event_id)
            AND event_access_grants.subject_type = 'user'
            AND event_access_grants.subject_id = sqlc.arg(user_id)
            AND event_access_grants.role_key IN ('event_moderator', 'event_observer')
        RETURNING event_id, subject_id, role_key),
     stored AS (INSERT INTO event_access_grants (event_id, subject_id, role_key, reason)
         VALUES (sqlc.arg(event_id), sqlc.arg(user_id), 'event_owner', 'staff')
         ON CONFLICT (event_id, subject_type, subject_id, role_key) DO UPDATE SET expires_at = NULL
         RETURNING event_id, subject_id, role_key, (xmax = 0) AS inserted)
INSERT
INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
SELECT 'revoke', 'event', gone.event_id, gone.subject_id, gone.role_key, 'staff'
FROM gone
UNION ALL
SELECT 'grant', 'event', stored.event_id, stored.subject_id, stored.role_key, 'staff'
FROM stored
WHERE inserted;

-- name: ListEventHeadRows :many
SELECT subject_id AS user_id
FROM event_access_grants
WHERE event_id = sqlc.arg(event_id)
  AND role_key = 'event_owner';

-- name: DeleteEventHeadRow :exec
WITH gone AS (
    DELETE FROM event_access_grants
        WHERE event_access_grants.event_id = sqlc.arg(event_id)
            AND event_access_grants.subject_type = 'user'
            AND event_access_grants.subject_id = sqlc.arg(user_id)
            AND event_access_grants.role_key = 'event_owner'
        RETURNING event_id, subject_id, role_key)
INSERT
INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
SELECT 'revoke', 'event', gone.event_id, gone.subject_id, gone.role_key, 'staff'
FROM gone;

-- name: GetEventHeadID :one
SELECT subject_id
FROM event_access_grants
WHERE event_id = sqlc.arg(event_id)
  AND role_key = 'event_owner';

-- name: ListEventHeads :many
-- The head of each of the events that has one, and the invitation of a head that waits.
SELECT e.id                                  AS event_id,
       u.id                                  AS user_id,
       coalesce(u.email, '')::text           AS email,
       coalesce(u.first_name, '')::text      AS first_name,
       coalesce(u.last_name, '')::text       AS last_name,
       (u.inactivity_warned_at IS NOT NULL)::boolean AS inactive,
       coalesce(i.email, '')::text           AS invited_email
FROM events e
         LEFT JOIN event_access_grants g ON g.event_id = e.id AND g.role_key = 'event_owner'
         LEFT JOIN users u ON u.id = g.subject_id AND u.deleted_at IS NULL
         LEFT JOIN event_staff_invitations i
                   ON i.event_id = e.id AND i.role_key = 'event_owner' AND i.closed_at IS NULL AND i.valid_until > now()
WHERE e.id = ANY (sqlc.arg(event_ids)::uuid[]);

-- name: ListActiveEventsHeadedBy :many
-- The events that are not archived whose head is the person.
SELECT e.id, e.name
FROM event_access_grants g
         JOIN events e ON e.id = g.event_id
WHERE g.role_key = 'event_owner'
  AND g.subject_id = sqlc.arg(user_id)
  AND (e.archive_at IS NULL OR e.archive_at > now())
ORDER BY e.available_from, e.id
LIMIT 20;

-- name: CloseHeadInvitations :many
UPDATE event_staff_invitations
SET closed_at     = now(),
    closed_reason = 'withdrawn'
WHERE event_id = sqlc.arg(event_id)
  AND role_key = 'event_owner'
  AND closed_at IS NULL
RETURNING id;

-- name: SetStaffInvitationHead :exec
UPDATE event_staff_invitations
SET reason = sqlc.arg(reason)
WHERE id = sqlc.arg(id);

-- name: GetStaffInvitationHead :one
SELECT reason
FROM event_staff_invitations
WHERE id = sqlc.arg(id);

-- name: DeleteUserEventGrants :exec
-- Every role a person holds at the event themself; roles through a group are changed in the group.
DELETE
FROM event_access_grants
WHERE event_id = sqlc.arg(event_id)
  AND subject_type = 'user'
  AND subject_id = sqlc.arg(user_id);

-- name: ReassignStaffInvitations :execrows
-- The invitations that still wait and that a former owner sent become the new owner's: what they offered stays.
UPDATE event_staff_invitations
SET invited_by = sqlc.arg(owner_id)::uuid
WHERE event_id = sqlc.arg(event_id)
  AND invited_by = sqlc.arg(former_id)::uuid
  AND closed_at IS NULL
  AND role_key <> 'event_owner';
