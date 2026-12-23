-- name: ListRightHolderUserIDs :many
-- Accounts in use that hold the right on everything: who is told about what that right decides.
SELECT DISTINCT h.user_id::uuid AS user_id
FROM access_holdings h
WHERE h.event_id IS NULL
  AND access_role_has(h.role_key, sqlc.arg(right_key))
ORDER BY 1;

-- name: ListEventRightHolderUserIDs :many
-- Those who hold the right through a role at this event. Holders on everything are not listed: the messages of one
-- event go to its own people.
SELECT DISTINCT h.user_id::uuid AS user_id
FROM access_holdings h
WHERE h.event_id = sqlc.arg(event_id)::uuid
  AND access_role_has(h.role_key, sqlc.arg(right_key))
ORDER BY 1;
