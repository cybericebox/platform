-- name: GetEventTeamFieldConfig :one
SELECT * FROM event_team_field_configs WHERE event_id = sqlc.arg(event_id);

-- name: UpsertEventTeamFieldConfig :one
INSERT INTO event_team_field_configs (event_id, version, enabled, required, document, updated_at, require_existing, block_submissions)
VALUES (sqlc.arg(event_id), 1, sqlc.arg(enabled), sqlc.arg(required), sqlc.arg(document), sqlc.arg(updated_at),
        sqlc.arg(require_existing), sqlc.arg(block_submissions))
ON CONFLICT (event_id) DO UPDATE SET
    version = event_team_field_configs.version + 1,
    enabled = EXCLUDED.enabled,
    required = EXCLUDED.required,
    document = EXCLUDED.document,
    updated_at = EXCLUDED.updated_at,
    require_existing = EXCLUDED.require_existing,
    block_submissions = EXCLUDED.block_submissions
RETURNING *;

-- name: UpdateEventTeamExtraFields :execrows
-- fields_missing is written together with the answers when known (NULL keeps it).
UPDATE event_teams SET extra_fields = sqlc.arg(extra_fields),
    fields_missing = COALESCE(sqlc.narg(fields_missing)::int, fields_missing)
WHERE event_id = sqlc.arg(event_id) AND id = sqlc.arg(team_id);

-- name: GetEventTeamExtraFields :one
SELECT extra_fields FROM event_teams
WHERE event_id = sqlc.arg(event_id) AND id = sqlc.arg(team_id);

-- name: CountEventTeamsAnsweredAny :one
-- How many teams answered one of the questions.
SELECT count(*)::bigint FROM event_teams
WHERE event_id = sqlc.arg(event_id) AND extra_fields ?| sqlc.arg(keys)::text[];

-- name: RemoveEventTeamAnswers :execrows
-- The answers to questions that are removed from the team fields.
UPDATE event_teams SET extra_fields = extra_fields - sqlc.arg(keys)::text[]
WHERE event_id = sqlc.arg(event_id) AND extra_fields ?| sqlc.arg(keys)::text[];

-- name: ReleaseEventTeamAnswerFiles :execrows
-- The files uploaded to questions that are removed from the team fields; media GC reclaims the blobs.
WITH doomed AS (
    DELETE FROM event_answer_files
    WHERE event_id = sqlc.arg(event_id) AND scope = 'team' AND field_key = ANY(sqlc.arg(keys)::text[])
    RETURNING file_id)
DELETE FROM file_references r
WHERE r.ref_type = 'event_answer_file'
  AND r.ref_id IN (SELECT file_id FROM doomed);
