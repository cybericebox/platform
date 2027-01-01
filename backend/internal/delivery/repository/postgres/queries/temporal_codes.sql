-- name: CreateTemporalCode :one
INSERT INTO temporal_codes (id, code, type, data, expires_at)
VALUES ($1, $2, $3, $4, $5) RETURNING *;

-- name: GetTemporalCodeByCode :one
SELECT *
FROM temporal_codes
WHERE code = $1;

-- name: DeleteTemporalCode :execrows
DELETE
FROM temporal_codes
WHERE id = $1;

-- name: DeleteTemporalCodesForUser :execrows
-- Every code of the type issued to the user (the payload names the user): a
-- password reset revokes the reset links still in the mailbox.
DELETE
FROM temporal_codes
WHERE type = sqlc.arg(type)
  AND data ->> 'UserID' = sqlc.arg(user_id)::text;

-- name: DeleteTemporalCodesOfType :execrows
-- Every code of the type, whoever it was issued to: one link for the first administrator lives at a time.
DELETE
FROM temporal_codes
WHERE type = $1;

-- name: CountTemporalCodeAttempt :execrows
-- Takes one of the answers a code allows before the answer is checked, so parallel guesses can not pass the limit.
-- No row: the code is gone or its answers are spent.
UPDATE temporal_codes
SET data = jsonb_set(data, '{Attempts}', to_jsonb(COALESCE((data ->> 'Attempts')::int, 0) + 1))
WHERE id = sqlc.arg(id)
  AND type = sqlc.arg(type)
  AND COALESCE((data ->> 'Attempts')::int, 0) < sqlc.arg(max_attempts)::int;
