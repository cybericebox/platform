-- name: GetEventSignInCodeEnabled :one
SELECT sign_in_code_enabled
FROM event_configs
WHERE event_id = $1;

-- name: SetEventSignInCodeEnabled :execrows
-- A narrow write outside the config aggregate: it leaves updated_at, the optimistic lock of the settings form, alone.
UPDATE event_configs
SET sign_in_code_enabled = sqlc.arg(enabled)
WHERE event_id = sqlc.arg(event_id);

-- name: UpsertEventSignInCode :exec
INSERT INTO event_sign_in_codes (event_id, user_id, code_hash, issued_by, created_at, expires_at)
VALUES (sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(code_hash), sqlc.arg(issued_by), sqlc.arg(created_at), sqlc.arg(expires_at))
ON CONFLICT (event_id, user_id) DO UPDATE
    SET code_hash  = EXCLUDED.code_hash,
        issued_by  = EXCLUDED.issued_by,
        created_at = EXCLUDED.created_at,
        expires_at = EXCLUDED.expires_at;

-- name: ConsumeEventSignInCode :one
-- One use: the row goes with the read, so of two tries with one code only one gets a person.
DELETE
FROM event_sign_in_codes
WHERE event_id = sqlc.arg(event_id)
  AND code_hash = ANY (sqlc.arg(code_hashes)::text[])
  AND expires_at > sqlc.arg(now)
RETURNING user_id;

-- name: DeleteEventSignInCodes :exec
DELETE
FROM event_sign_in_codes
WHERE event_id = $1;

-- name: LockEventSignIn :exec
-- Serialises the tries of one event across instances, so the limits are counted and the failure written as one step.
SELECT pg_advisory_xact_lock(hashtextextended('event-sign-in:' || sqlc.arg(event_id)::uuid::text, 0));

-- name: DeleteOldEventSignInFailures :exec
DELETE
FROM event_sign_in_failures
WHERE created_at <= sqlc.arg(before);

-- name: CountEventSignInFailures :one
SELECT count(*) FILTER (WHERE browser_hash = sqlc.arg(browser_hash))::bigint AS by_browser,
       count(*) FILTER (WHERE address_hash = sqlc.arg(address_hash))::bigint AS by_address,
       count(*)::bigint                                                       AS by_event
FROM event_sign_in_failures
WHERE event_id = sqlc.arg(event_id)
  AND created_at > sqlc.arg(since);

-- name: CreateEventSignInFailure :exec
INSERT INTO event_sign_in_failures (event_id, browser_hash, address_hash, created_at)
VALUES ($1, $2, $3, $4);
