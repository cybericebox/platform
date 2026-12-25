-- name: GetAssistantSessionEndpoint :one
-- Where the session is served, for its author only: somebody else's session is the same as none.
SELECT endpoint
FROM assistant_sessions
WHERE session_id = sqlc.arg(session_id)
  AND user_id = sqlc.arg(user_id);

-- name: CreateAssistantSession :execrows
-- Remembers where a new session is served and whose it is, and forgets those opened before the cutoff. No row is written
-- when the id is already somebody else's session.
WITH expired AS (
    DELETE FROM assistant_sessions AS old WHERE old.created_at < sqlc.arg(expired_before)
)
INSERT INTO assistant_sessions (session_id, user_id, endpoint, created_at)
VALUES (sqlc.arg(session_id), sqlc.arg(user_id), sqlc.arg(endpoint), sqlc.arg(created_at))
ON CONFLICT (session_id) DO UPDATE SET endpoint   = EXCLUDED.endpoint,
                                       created_at = EXCLUDED.created_at
WHERE assistant_sessions.user_id = EXCLUDED.user_id;
