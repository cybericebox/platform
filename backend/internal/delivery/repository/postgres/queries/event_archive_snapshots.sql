-- name: SaveEventArchiveSnapshot :exec
-- Written in the transaction of the archive; a second archive of the same event (after a restore) replaces the row.
INSERT INTO event_archive_snapshots (event_id, archived_at, archived_by, archive_at, lifecycle_configured, join_policy,
                                     publish_at, start_at, finish_at, withdraw_at, manual_finished_at)
VALUES (sqlc.arg(event_id), sqlc.arg(archived_at), sqlc.arg(archived_by), sqlc.arg(archive_at),
        sqlc.arg(lifecycle_configured), sqlc.arg(join_policy), sqlc.arg(publish_at), sqlc.arg(start_at),
        sqlc.arg(finish_at), sqlc.arg(withdraw_at), sqlc.arg(manual_finished_at))
ON CONFLICT (event_id) DO UPDATE
    SET archived_at          = EXCLUDED.archived_at,
        archived_by          = EXCLUDED.archived_by,
        archive_at           = EXCLUDED.archive_at,
        lifecycle_configured = EXCLUDED.lifecycle_configured,
        join_policy          = EXCLUDED.join_policy,
        publish_at           = EXCLUDED.publish_at,
        start_at             = EXCLUDED.start_at,
        finish_at            = EXCLUDED.finish_at,
        withdraw_at          = EXCLUDED.withdraw_at,
        manual_finished_at   = EXCLUDED.manual_finished_at;

-- name: GetEventArchiveSnapshot :one
SELECT *
FROM event_archive_snapshots
WHERE event_id = $1;

-- name: DeleteEventArchiveSnapshot :exec
DELETE
FROM event_archive_snapshots
WHERE event_id = $1;
