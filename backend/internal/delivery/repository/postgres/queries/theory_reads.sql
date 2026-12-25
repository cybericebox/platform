-- name: MarkTheoryRead :exec
INSERT INTO event_theory_reads (event_id, user_id, event_challenge_id, read_at)
VALUES (sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(event_challenge_id), sqlc.arg(read_at))
ON CONFLICT (user_id, event_challenge_id) DO NOTHING;

-- name: ListTheoryReads :many
SELECT event_challenge_id
FROM event_theory_reads
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id);
