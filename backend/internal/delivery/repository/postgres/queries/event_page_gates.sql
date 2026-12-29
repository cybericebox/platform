-- name: GetEventPageGate :one
SELECT page_id, event_id, blocks, version, updated_by, updated_at, agree_text, agree_align, agreed_text
FROM event_page_gates
WHERE page_id = sqlc.arg(page_id)
  AND event_id = sqlc.arg(event_id);

-- name: ListEventPageGates :many
SELECT page_id, event_id, blocks, version, updated_by, updated_at, agree_text, agree_align, agreed_text
FROM event_page_gates
WHERE event_id = sqlc.arg(event_id);

-- name: UpsertEventPageGate :one
-- The version moves only when the organiser asks everybody to confirm again.
INSERT INTO event_page_gates (page_id, event_id, blocks, version, updated_by, updated_at, agree_text, agree_align, agreed_text)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(blocks), 1, sqlc.narg(updated_by), sqlc.arg(updated_at),
        COALESCE(sqlc.narg(agree_text)::text, ''),
        COALESCE(sqlc.narg(agree_align)::text, 'left'),
        COALESCE(sqlc.narg(agreed_text)::text, ''))
ON CONFLICT (page_id) DO UPDATE
    SET blocks     = excluded.blocks,
        version    = event_page_gates.version + CASE WHEN sqlc.arg(reconfirm)::boolean THEN 1 ELSE 0 END,
        updated_by = excluded.updated_by,
        updated_at = excluded.updated_at,
        agree_text = COALESCE(sqlc.narg(agree_text)::text, event_page_gates.agree_text),
        agree_align = COALESCE(sqlc.narg(agree_align)::text, event_page_gates.agree_align),
        agreed_text = COALESCE(sqlc.narg(agreed_text)::text, event_page_gates.agreed_text)
RETURNING page_id, event_id, blocks, version, updated_by, updated_at, agree_text, agree_align, agreed_text;

-- name: ListUnconfirmedEventPageGates :many
-- The published pages that block something the person has not confirmed (and nobody waived) at the current version.
SELECT page.id AS page_id, page.slug, page.title, gate.blocks, gate.version, gate.agree_text, gate.agree_align
FROM event_page_gates gate
         JOIN event_pages page ON page.id = gate.page_id
         LEFT JOIN event_page_confirmations confirmation
                   ON confirmation.page_id = gate.page_id AND confirmation.user_id = sqlc.arg(user_id)
WHERE gate.event_id = sqlc.arg(event_id)
  AND page.published_at IS NOT NULL
  AND jsonb_array_length(gate.blocks) > 0
  AND COALESCE(confirmation.confirmed_version, 0) < gate.version
  AND COALESCE(confirmation.waived_version, 0) < gate.version
ORDER BY page.navigation_order, page.id;

-- name: ListConfirmedEventPageGates :many
-- The published pages that block something and the person has agreed to at the current version.
SELECT page.id AS page_id, page.slug, page.title, gate.agreed_text, gate.agree_align, confirmation.confirmed_at
FROM event_page_gates gate
         JOIN event_pages page ON page.id = gate.page_id
         JOIN event_page_confirmations confirmation
              ON confirmation.page_id = gate.page_id AND confirmation.user_id = sqlc.arg(user_id)
WHERE gate.event_id = sqlc.arg(event_id)
  AND page.published_at IS NOT NULL
  AND jsonb_array_length(gate.blocks) > 0
  AND confirmation.confirmed_version >= gate.version
ORDER BY page.navigation_order, page.id;

-- name: ConfirmEventPage :one
-- A person confirms the current version of a page for themself; a repeat keeps the first time of that version.
INSERT INTO event_page_confirmations (page_id, event_id, user_id, confirmed_version, confirmed_at)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(version), sqlc.arg(at))
ON CONFLICT (page_id, user_id) DO UPDATE
    SET confirmed_version = excluded.confirmed_version,
        confirmed_at      = CASE
                                WHEN event_page_confirmations.confirmed_version = excluded.confirmed_version
                                    THEN event_page_confirmations.confirmed_at
                                ELSE excluded.confirmed_at END
RETURNING page_id, event_id, user_id, confirmed_version, confirmed_at, waived_version, waived_by, waived_at, waive_reason;

-- name: WaiveEventPage :one
-- An organiser waives the page for one person at the current version: who, when and why stay.
INSERT INTO event_page_confirmations (page_id, event_id, user_id, waived_version, waived_by, waived_at, waive_reason)
VALUES (sqlc.arg(page_id), sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(version), sqlc.arg(waived_by), sqlc.arg(at),
        sqlc.arg(reason))
ON CONFLICT (page_id, user_id) DO UPDATE
    SET waived_version = excluded.waived_version,
        waived_by      = excluded.waived_by,
        waived_at      = excluded.waived_at,
        waive_reason   = excluded.waive_reason
RETURNING page_id, event_id, user_id, confirmed_version, confirmed_at, waived_version, waived_by, waived_at, waive_reason;

-- name: CountEventPageConfirmations :one
-- The people a page asks (participants and applicants, not pending invitations) and how many of them confirmed or were
-- waived at its current version.
SELECT count(*)::bigint                                                                  AS total,
       count(*) FILTER (WHERE confirmation.confirmed_version >= gate.version)::bigint     AS confirmed,
       count(*) FILTER (WHERE COALESCE(confirmation.confirmed_version, 0) < gate.version
           AND confirmation.waived_version >= gate.version)::bigint                       AS waived
FROM event_page_gates gate
         JOIN event_participants participant ON participant.event_id = gate.event_id
    AND (participant.status = 2 OR (participant.status = 1 AND NOT participant.invited))
         LEFT JOIN event_page_confirmations confirmation
                   ON confirmation.page_id = gate.page_id AND confirmation.user_id = participant.user_id
WHERE gate.page_id = sqlc.arg(page_id)
  AND gate.event_id = sqlc.arg(event_id);

-- name: ListEventPageGatePeople :many
-- The same people one by one, newest first, with what each did. state '' means any; search matches name, pseudonym,
-- team and (not for a viewer with masked addresses) email.
WITH asked AS (SELECT participant.user_id,
                      participant.created_at,
                      TRIM(concat_ws(' ', event_shown_name(participant.event_id, participant.user_id, person.first_name), event_shown_name(participant.event_id, participant.user_id, person.last_name)))::text AS full_name,
                      event_participant_public_name(participant.event_id, participant.user_id)::text AS public_name,
                      person.email,
                      COALESCE(event_team_public_name(team.individual, team.event_id, team.captain_id, team.name), '')::text AS team_name,
                      (CASE
                           WHEN confirmation.confirmed_version >= gate.version THEN 'agreed'
                           WHEN confirmation.waived_version >= gate.version THEN 'waived'
                           ELSE 'waiting' END)::text AS state,
                      confirmation.confirmed_at,
                      confirmation.waived_at
               FROM event_page_gates gate
                        JOIN event_participants participant ON participant.event_id = gate.event_id
                   AND (participant.status = 2 OR (participant.status = 1 AND NOT participant.invited))
                        JOIN users person ON person.id = participant.user_id
                        LEFT JOIN event_teams team ON team.id = participant.team_id
                        LEFT JOIN event_page_confirmations confirmation
                                  ON confirmation.page_id = gate.page_id AND confirmation.user_id = participant.user_id
               WHERE gate.page_id = sqlc.arg(page_id)
                 AND gate.event_id = sqlc.arg(event_id)),
     matching AS (SELECT asked.*, count(*) OVER () AS matching_total
                  FROM asked
                  WHERE (sqlc.arg(state)::text = '' OR asked.state = sqlc.arg(state)::text)
                    AND (sqlc.arg(search)::text = ''
                      OR (NOT sqlc.arg(hide_emails)::boolean AND asked.email ILIKE '%' || sqlc.arg(search)::text || '%')
                      OR asked.full_name ILIKE '%' || sqlc.arg(search)::text || '%'
                      OR asked.public_name ILIKE '%' || sqlc.arg(search)::text || '%'
                      OR asked.team_name ILIKE '%' || sqlc.arg(search)::text || '%'))
SELECT user_id,
       full_name,
       public_name,
       email,
       team_name,
       state,
       confirmed_at,
       waived_at,
       matching_total
FROM matching
WHERE (created_at, user_id) < (sqlc.arg(cursor_created_at)::timestamptz, sqlc.arg(cursor_id)::uuid)
ORDER BY created_at DESC, user_id DESC
LIMIT sqlc.arg(limit_val);
