-- name: GetAssistantSessionEndpoint :one
-- Where the session is served.
SELECT endpoint
FROM assistant_sessions
WHERE session_id = sqlc.arg(session_id);

-- name: CreateAssistantSession :exec
-- Remembers where a new session is served and forgets those opened before the cutoff.
WITH expired AS (
    DELETE FROM assistant_sessions AS old WHERE old.created_at < sqlc.arg(expired_before)
)
INSERT INTO assistant_sessions (session_id, endpoint, created_at)
VALUES (sqlc.arg(session_id), sqlc.arg(endpoint), sqlc.arg(created_at))
ON CONFLICT (session_id) DO UPDATE SET endpoint   = EXCLUDED.endpoint,
                                       created_at = EXCLUDED.created_at;
