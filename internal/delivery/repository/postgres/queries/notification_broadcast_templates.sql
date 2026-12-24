-- name: CreateNotificationBroadcastTemplate :one
-- The template owns references to the uploaded images of its email body (file_ids), so the media cleanup keeps them.
WITH referenced AS (
    INSERT INTO file_references (ref_type, ref_id, file_id)
        SELECT sqlc.arg(ref_type)::text, sqlc.arg(id)::uuid, unnest(sqlc.arg(file_ids)::uuid[])
        ON CONFLICT DO NOTHING)
INSERT INTO notification_broadcast_templates (id, scope_event_id, name, channels, subject, preheader, email_body,
                                              email_styling, inapp_title, inapp_body, inapp_link, created_by, updated_by)
VALUES (sqlc.arg(id), sqlc.narg(scope_event_id), sqlc.arg(name), sqlc.arg(channels)::text[], sqlc.arg(subject),
        sqlc.arg(preheader), sqlc.arg(email_body), sqlc.arg(email_styling), sqlc.arg(inapp_title),
        sqlc.arg(inapp_body), sqlc.arg(inapp_link), sqlc.narg(actor), sqlc.narg(actor))
RETURNING id;

-- name: UpdateNotificationBroadcastTemplate :execrows
-- Only within its own scope: scope_filter is 'platform' or the Event id. The image references follow the new body.
WITH saved AS (
    UPDATE notification_broadcast_templates
        SET name = sqlc.arg(name),
            channels = sqlc.arg(channels)::text[],
            subject = sqlc.arg(subject),
            preheader = sqlc.arg(preheader),
            email_body = sqlc.arg(email_body),
            email_styling = sqlc.arg(email_styling),
            inapp_title = sqlc.arg(inapp_title),
            inapp_body = sqlc.arg(inapp_body),
            inapp_link = sqlc.arg(inapp_link),
            updated_by = sqlc.narg(actor),
            updated_at = now()
        WHERE id = sqlc.arg(id)
            AND ((sqlc.arg(scope_filter)::text = 'platform' AND scope_event_id IS NULL)
                OR scope_event_id::text = sqlc.arg(scope_filter)::text)
        RETURNING id),
     released AS (
         DELETE FROM file_references
             WHERE ref_type = sqlc.arg(ref_type)::text
                 AND ref_id IN (SELECT id FROM saved)
                 AND NOT (file_id = ANY (COALESCE(sqlc.arg(file_ids)::uuid[], '{}')))),
     referenced AS (
         INSERT INTO file_references (ref_type, ref_id, file_id)
             SELECT sqlc.arg(ref_type)::text, saved.id, unnest(sqlc.arg(file_ids)::uuid[])
             FROM saved
             ON CONFLICT DO NOTHING)
SELECT id
FROM saved;

-- name: DeleteNotificationBroadcastTemplate :execrows
WITH removed AS (
    DELETE FROM notification_broadcast_templates
        WHERE id = sqlc.arg(id)
            AND ((sqlc.arg(scope_filter)::text = 'platform' AND scope_event_id IS NULL)
                OR scope_event_id::text = sqlc.arg(scope_filter)::text)
        RETURNING id),
     released AS (
         DELETE FROM file_references
             WHERE ref_type = sqlc.arg(ref_type)::text
                 AND ref_id IN (SELECT id FROM removed))
SELECT id
FROM removed;

-- name: ListNotificationBroadcastTemplates :many
-- scope_filter: 'platform' = platform templates, otherwise the Event id.
-- Recently edited first.
SELECT t.*,
       COALESCE(NULLIF(btrim(u.first_name || ' ' || u.last_name), ''), u.email, '')::text AS updated_by_name
FROM notification_broadcast_templates t
LEFT JOIN users u ON u.id = t.updated_by
WHERE (sqlc.arg(scope_filter)::text = 'platform' AND t.scope_event_id IS NULL)
   OR t.scope_event_id::text = sqlc.arg(scope_filter)::text
ORDER BY t.updated_at DESC, t.id DESC
LIMIT sqlc.arg(limit_val);

-- name: GetNotificationBroadcastTemplate :one
SELECT t.*,
       COALESCE(NULLIF(btrim(u.first_name || ' ' || u.last_name), ''), u.email, '')::text AS updated_by_name
FROM notification_broadcast_templates t
LEFT JOIN users u ON u.id = t.updated_by
WHERE t.id = sqlc.arg(id)
  AND ((sqlc.arg(scope_filter)::text = 'platform' AND t.scope_event_id IS NULL)
    OR t.scope_event_id::text = sqlc.arg(scope_filter)::text);

-- name: BroadcastTemplateUsesFile :one
-- Whether a saved broadcast template of this very scope (no scope_event_id: the platform) uses the file.
SELECT EXISTS(SELECT 1
              FROM file_references r
                       JOIN notification_broadcast_templates t ON t.id = r.ref_id
              WHERE r.ref_type = sqlc.arg(ref_type)::text
                AND r.file_id = sqlc.arg(file_id)
                AND t.scope_event_id IS NOT DISTINCT FROM sqlc.narg(scope_event_id))::boolean;
