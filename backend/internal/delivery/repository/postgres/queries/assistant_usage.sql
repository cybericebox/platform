-- What the platform's own tables say about the use of the assistant in [from_at, to_at): counts only, no names.

-- name: CountAssistantSessionsCreated :one
-- The places of old sessions are forgotten, so a period that starts earlier than they are kept counts only the rest.
SELECT count(*)::bigint
FROM assistant_sessions
WHERE created_at >= sqlc.arg(from_at)::timestamptz
  AND created_at < sqlc.arg(to_at)::timestamptz;

-- name: CountAssistantSaved :one
-- The tasks saved from a chat and how many people saved them.
SELECT count(*)::bigint AS saved, count(DISTINCT author_id)::bigint AS authors
FROM assistant_saves
WHERE state = 'done'
  AND created_at >= sqlc.arg(from_at)::timestamptz
  AND created_at < sqlc.arg(to_at)::timestamptz;

-- name: ListAssistantSaveFailures :many
-- The saves that failed, by the code of the reason.
SELECT failure_code, count(*)::bigint AS total
FROM assistant_saves
WHERE state = 'failed'
  AND created_at >= sqlc.arg(from_at)::timestamptz
  AND created_at < sqlc.arg(to_at)::timestamptz
GROUP BY failure_code
ORDER BY total DESC, failure_code;
