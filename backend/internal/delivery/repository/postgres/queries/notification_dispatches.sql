-- name: CreateDispatch :one
INSERT INTO notification_dispatches (id, notification_type, recipient_user_id, status, scope_event_id, broadcast_id)
VALUES ($1, $2, $3, $4, $5, $6) RETURNING *;

-- name: SetDispatchStatus :exec
UPDATE notification_dispatches
SET status     = $2,
    updated_at = now()
WHERE id = $1;

-- name: UpsertDispatchTarget :exec
-- attempts is the real number of delivery attempts of this run (dispatcher
-- rounds plus an SMTP fallback), added to any earlier run of the same target.
INSERT INTO notification_dispatch_targets (dispatch_id, channel, status, error, attempts, transport, recipient, fallback_error, smtp_connection_key, smtp_provider_id, reason_code, fallback_reason_code)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) ON CONFLICT (dispatch_id, channel) DO
UPDATE
    SET status = EXCLUDED.status,
    error = EXCLUDED.error,
    attempts = notification_dispatch_targets.attempts + EXCLUDED.attempts,
    transport = EXCLUDED.transport,
    recipient = EXCLUDED.recipient,
    fallback_error = EXCLUDED.fallback_error,
    reason_code = EXCLUDED.reason_code,
    fallback_reason_code = EXCLUDED.fallback_reason_code,
    smtp_connection_key = EXCLUDED.smtp_connection_key,
    smtp_provider_id = EXCLUDED.smtp_provider_id,
    updated_at = now();

-- name: GetDispatch :one
SELECT d.*, COALESCE(u.email, '')::text AS recipient_email,
       COALESCE(btrim(u.first_name || ' ' || u.last_name), '')::text AS recipient_name,
       COALESCE(e.name, '')::text AS event_name
FROM notification_dispatches d
LEFT JOIN users u ON u.id = d.recipient_user_id
LEFT JOIN events e ON e.id = d.scope_event_id
WHERE d.id = $1;

-- name: ListDispatches :many
-- Journal page. channel/result/transport filter on the per-channel targets:
-- a dispatch matches when one of its targets matches all of them. Several
-- values of one filter are alternatives.
SELECT d.*, COALESCE(u.email, '')::text AS recipient_email,
       COALESCE(btrim(u.first_name || ' ' || u.last_name), '')::text AS recipient_name,
       COALESCE(e.name, '')::text AS event_name
FROM notification_dispatches d
LEFT JOIN users u ON u.id = d.recipient_user_id
LEFT JOIN events e ON e.id = d.scope_event_id
WHERE (coalesce(cardinality(sqlc.arg(type_filters)::text[]), 0) = 0 OR d.notification_type = ANY (sqlc.arg(type_filters)::text[]))
  AND (coalesce(cardinality(sqlc.arg(status_filters)::text[]), 0) = 0 OR d.status = ANY (sqlc.arg(status_filters)::text[]))
  AND (sqlc.arg(user_filter)::text = '' OR d.recipient_user_id = sqlc.arg(user_filter)::uuid)
  AND (coalesce(cardinality(sqlc.arg(event_filters)::uuid[]), 0) = 0 OR d.scope_event_id = ANY (sqlc.arg(event_filters)::uuid[]))
  AND (sqlc.arg(from_filter)::text = '' OR d.created_at >= NULLIF(sqlc.arg(from_filter)::text, '')::timestamptz)
  AND (sqlc.arg(to_filter)::text = '' OR d.created_at < NULLIF(sqlc.arg(to_filter)::text, '')::timestamptz)
  AND (sqlc.arg(recipient_filter)::text = '' OR EXISTS (
    SELECT 1 FROM users ru
    WHERE ru.id = d.recipient_user_id
      AND (strpos(lower(ru.email), lower(sqlc.arg(recipient_filter)::text)) > 0
           OR strpos(lower(btrim(ru.first_name || ' ' || ru.last_name)), lower(sqlc.arg(recipient_filter)::text)) > 0)))
  AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0
       OR EXISTS (SELECT 1 FROM notification_dispatch_targets t
                  WHERE t.dispatch_id = d.id
                    AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 OR t.channel = ANY (sqlc.arg(channel_filters)::text[]))
                    AND (coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 OR t.status = ANY (sqlc.arg(result_filters)::text[]))
                    AND (coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0 OR t.transport = ANY (sqlc.arg(transport_filters)::text[]))))
  AND (sqlc.arg(cursor_filter)::text = '' OR (d.created_at, d.id) < (
    SELECT created_at, id FROM notification_dispatches WHERE id = NULLIF(sqlc.arg(cursor_filter)::text, '')::uuid
  ))
  -- the rows of one sorted page of an event journal (ListDispatchSortKeys chose them)
  AND (sqlc.narg(ids)::uuid[] IS NULL OR d.id = ANY(sqlc.narg(ids)::uuid[]))
ORDER BY
  CASE WHEN sqlc.arg(sort_by)::text = 'type' AND sqlc.arg(sort_dir)::text = 'asc' THEN d.notification_type END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'type' AND sqlc.arg(sort_dir)::text = 'desc' THEN d.notification_type END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'recipient' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(COALESCE(u.email, '')) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'recipient' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(COALESCE(u.email, '')) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'event' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(COALESCE(e.name, '')) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'event' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(COALESCE(e.name, '')) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'asc' THEN d.status END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'desc' THEN d.status END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'created' AND sqlc.arg(sort_dir)::text = 'asc' THEN d.created_at END ASC,
  d.created_at DESC, d.id DESC
LIMIT sqlc.arg(limit_val) OFFSET sqlc.arg(offset_val);

-- name: ListDispatchSortKeys :many
-- One page of an event's sending log sorted by a chosen column: the ids in order with their sort keys (text for every
-- column, so one keyset (key, id) pages all of them). Time, status, attempts and transport are those of the target of
-- the shown channel, as the log shows them; the recipient sorts by the address only for a reader who sees it. The
-- filters are those of ListDispatches; event_filter is always set.
SELECT page.id, page.sort_key
FROM (
    SELECT d.id,
           (CASE sqlc.arg(sort_by)::text
                WHEN 'time' THEN to_char(COALESCE(shown.updated_at, d.created_at) AT TIME ZONE 'UTC', 'YYYYMMDDHH24MISSUS')
                WHEN 'recipient' THEN lower(btrim(COALESCE(u.first_name || ' ' || u.last_name, '')))
                    || CASE WHEN sqlc.arg(with_address)::bool THEN ' ' || lower(COALESCE(u.email, '')) ELSE '' END
                WHEN 'type' THEN d.notification_type
                WHEN 'status' THEN COALESCE(shown.status, '')
                WHEN 'attempts' THEN lpad(COALESCE(shown.attempts, 0)::text, 12, '0')
                WHEN 'transport' THEN CASE WHEN shown.transport = 'env' THEN 'platform' ELSE COALESCE(shown.transport, '') END
                ELSE '' END)::text AS sort_key
    FROM notification_dispatches d
    LEFT JOIN users u ON u.id = d.recipient_user_id
    LEFT JOIN notification_dispatch_targets shown ON shown.dispatch_id = d.id AND shown.channel = sqlc.arg(shown_channel)::text
    WHERE d.scope_event_id = sqlc.arg(event_id)::uuid
      AND (coalesce(cardinality(sqlc.arg(type_filters)::text[]), 0) = 0 OR d.notification_type = ANY (sqlc.arg(type_filters)::text[]))
      AND (coalesce(cardinality(sqlc.arg(status_filters)::text[]), 0) = 0 OR d.status = ANY (sqlc.arg(status_filters)::text[]))
      AND (sqlc.arg(user_filter)::text = '' OR d.recipient_user_id = sqlc.arg(user_filter)::uuid)
      AND (sqlc.arg(from_filter)::text = '' OR d.created_at >= NULLIF(sqlc.arg(from_filter)::text, '')::timestamptz)
      AND (sqlc.arg(to_filter)::text = '' OR d.created_at < NULLIF(sqlc.arg(to_filter)::text, '')::timestamptz)
      AND (sqlc.arg(recipient_filter)::text = '' OR EXISTS (
        SELECT 1 FROM users ru
        WHERE ru.id = d.recipient_user_id
          AND (strpos(lower(ru.email), lower(sqlc.arg(recipient_filter)::text)) > 0
               OR strpos(lower(btrim(ru.first_name || ' ' || ru.last_name)), lower(sqlc.arg(recipient_filter)::text)) > 0)))
      AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0
           OR EXISTS (SELECT 1 FROM notification_dispatch_targets t
                      WHERE t.dispatch_id = d.id
                        AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 OR t.channel = ANY (sqlc.arg(channel_filters)::text[]))
                        AND (coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 OR t.status = ANY (sqlc.arg(result_filters)::text[]))
                        AND (coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0 OR t.transport = ANY (sqlc.arg(transport_filters)::text[]))))
) page
WHERE sqlc.arg(first_page)::bool
   OR (sqlc.arg(descending)::bool AND (page.sort_key, page.id) < (sqlc.arg(after_key)::text, sqlc.arg(after_id)::uuid))
   OR (NOT sqlc.arg(descending)::bool AND (page.sort_key, page.id) > (sqlc.arg(after_key)::text, sqlc.arg(after_id)::uuid))
ORDER BY CASE WHEN sqlc.arg(descending)::bool THEN page.sort_key END DESC,
         CASE WHEN NOT sqlc.arg(descending)::bool THEN page.sort_key END ASC,
         CASE WHEN sqlc.arg(descending)::bool THEN page.id END DESC,
         CASE WHEN NOT sqlc.arg(descending)::bool THEN page.id END ASC
LIMIT sqlc.arg(limit_val);

-- name: CountDispatches :one
SELECT count(*)
FROM notification_dispatches d
WHERE (coalesce(cardinality(sqlc.arg(type_filters)::text[]), 0) = 0 OR d.notification_type = ANY (sqlc.arg(type_filters)::text[]))
  AND (coalesce(cardinality(sqlc.arg(status_filters)::text[]), 0) = 0 OR d.status = ANY (sqlc.arg(status_filters)::text[]))
  AND (sqlc.arg(user_filter)::text = '' OR d.recipient_user_id = sqlc.arg(user_filter)::uuid)
  AND (coalesce(cardinality(sqlc.arg(event_filters)::uuid[]), 0) = 0 OR d.scope_event_id = ANY (sqlc.arg(event_filters)::uuid[]))
  AND (sqlc.arg(from_filter)::text = '' OR d.created_at >= NULLIF(sqlc.arg(from_filter)::text, '')::timestamptz)
  AND (sqlc.arg(to_filter)::text = '' OR d.created_at < NULLIF(sqlc.arg(to_filter)::text, '')::timestamptz)
  AND (sqlc.arg(recipient_filter)::text = '' OR EXISTS (
    SELECT 1 FROM users ru
    WHERE ru.id = d.recipient_user_id
      AND (strpos(lower(ru.email), lower(sqlc.arg(recipient_filter)::text)) > 0
           OR strpos(lower(btrim(ru.first_name || ' ' || ru.last_name)), lower(sqlc.arg(recipient_filter)::text)) > 0)))
  AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 AND coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0
       OR EXISTS (SELECT 1 FROM notification_dispatch_targets t
                  WHERE t.dispatch_id = d.id
                    AND (coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 OR t.channel = ANY (sqlc.arg(channel_filters)::text[]))
                    AND (coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 OR t.status = ANY (sqlc.arg(result_filters)::text[]))
                    AND (coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0 OR t.transport = ANY (sqlc.arg(transport_filters)::text[]))));

-- name: ListDispatchTargets :many
SELECT *
FROM notification_dispatch_targets
WHERE dispatch_id = $1
ORDER BY channel;

-- name: ListDispatchTargetsByDispatches :many
SELECT *
FROM notification_dispatch_targets
WHERE dispatch_id = ANY(sqlc.arg(dispatch_ids)::uuid[])
ORDER BY dispatch_id, channel;

-- name: CountDispatchesByStatusSince :many
SELECT status, count(*) ::bigint AS count
FROM notification_dispatches
WHERE created_at >= $1
GROUP BY status;

-- name: CountDispatchesByTypeSince :many
SELECT notification_type, count(*) ::bigint AS count
FROM notification_dispatches
WHERE created_at >= $1
GROUP BY notification_type;

-- name: CountTargetsByChannelStatusSince :many
SELECT t.channel, t.status, count(*) ::bigint AS count
FROM notification_dispatch_targets t
    JOIN notification_dispatches d
ON d.id = t.dispatch_id
WHERE d.created_at >= $1
GROUP BY t.channel, t.status;

-- name: CountEmailDeliveredSince :one
-- Messages delivered through one SMTP transport since a moment (the rolling
-- daily quota). event_id narrows the count to one Event's own transport; the
-- platform and env transports count every dispatch that went through them,
-- including Event mail that fell back to the platform.
SELECT count(*)::bigint
FROM notification_dispatch_targets t
WHERE t.channel = 'email'
  AND t.status = 'done'
  AND t.transport = sqlc.arg(transport)::text
  AND t.updated_at >= sqlc.arg(since)::timestamptz
  AND (sqlc.narg(event_id)::uuid IS NULL
       OR EXISTS (SELECT 1 FROM notification_dispatches d
                  WHERE d.id = t.dispatch_id AND d.scope_event_id = sqlc.narg(event_id)::uuid));

-- name: FacetDispatches :many
-- Counts of the dispatch log per value of one field (type, status, event, channel, result or transport) under
-- the other filters: the filter of the field itself is ignored. The target filters (channel, result, transport)
-- are met by one target of the dispatch, like in the list.
SELECT x.key::text AS key, count(DISTINCT x.id)::bigint AS count
FROM (SELECT d.id,
             CASE sqlc.arg(field)::text
                 WHEN 'type' THEN d.notification_type
                 WHEN 'status' THEN d.status
                 WHEN 'event' THEN d.scope_event_id::text
                 WHEN 'channel' THEN t.channel
                 WHEN 'result' THEN t.status
                 WHEN 'transport' THEN t.transport
             END AS key
      FROM notification_dispatches d
               LEFT JOIN users u ON u.id = d.recipient_user_id
               LEFT JOIN notification_dispatch_targets t
                         ON t.dispatch_id = d.id
                             AND (sqlc.arg(field)::text = 'channel' OR coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0 OR t.channel = ANY (sqlc.arg(channel_filters)::text[]))
                             AND (sqlc.arg(field)::text = 'result' OR coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0 OR t.status = ANY (sqlc.arg(result_filters)::text[]))
                             AND (sqlc.arg(field)::text = 'transport' OR coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0 OR t.transport = ANY (sqlc.arg(transport_filters)::text[]))
      WHERE (sqlc.arg(field)::text = 'type' OR coalesce(cardinality(sqlc.arg(type_filters)::text[]), 0) = 0 OR d.notification_type = ANY (sqlc.arg(type_filters)::text[]))
        AND (sqlc.arg(field)::text = 'status' OR coalesce(cardinality(sqlc.arg(status_filters)::text[]), 0) = 0 OR d.status = ANY (sqlc.arg(status_filters)::text[]))
  AND (sqlc.arg(user_filter)::text = '' OR d.recipient_user_id = sqlc.arg(user_filter)::uuid)
  AND (sqlc.arg(field)::text = 'event' OR coalesce(cardinality(sqlc.arg(event_filters)::uuid[]), 0) = 0 OR d.scope_event_id = ANY (sqlc.arg(event_filters)::uuid[]))
        AND (sqlc.arg(from_filter)::text = '' OR d.created_at >= NULLIF(sqlc.arg(from_filter)::text, '')::timestamptz)
        AND (sqlc.arg(to_filter)::text = '' OR d.created_at < NULLIF(sqlc.arg(to_filter)::text, '')::timestamptz)
        AND (sqlc.arg(recipient_filter)::text = '' OR EXISTS (
          SELECT 1 FROM users ru
          WHERE ru.id = d.recipient_user_id
            AND (strpos(lower(ru.email), lower(sqlc.arg(recipient_filter)::text)) > 0
                 OR strpos(lower(btrim(ru.first_name || ' ' || ru.last_name)), lower(sqlc.arg(recipient_filter)::text)) > 0)))
        -- A target filter that is on needs a target that meets it (the join already narrowed the targets).
        AND ((sqlc.arg(field)::text = 'channel' OR coalesce(cardinality(sqlc.arg(channel_filters)::text[]), 0) = 0)
             AND (sqlc.arg(field)::text = 'result' OR coalesce(cardinality(sqlc.arg(result_filters)::text[]), 0) = 0)
             AND (sqlc.arg(field)::text = 'transport' OR coalesce(cardinality(sqlc.arg(transport_filters)::text[]), 0) = 0)
             OR t.dispatch_id IS NOT NULL)) x
WHERE x.key IS NOT NULL
GROUP BY x.key;
