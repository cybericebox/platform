-- What archiving an event overwrites, kept so that restoring it brings the original times back. Archiving moves the
-- window end to now and rewrites the canonical lifecycle (publish, start, finish, withdraw) to a closed one, so without
-- this row the schedule is gone. One row per event, written in the transaction of the archive and removed when the
-- event is restored or deleted. Events archived before this table existed have no row: they restore without their
-- former times, and the restore answer says so.
CREATE TABLE event_archive_snapshots
(
    event_id             uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
    archived_at          timestamptz NOT NULL,
    archived_by          uuid REFERENCES users (id) ON DELETE SET NULL,
    archive_at           timestamptz,
    lifecycle_configured boolean     NOT NULL,
    join_policy          smallint    NOT NULL,
    publish_at           timestamptz NOT NULL,
    start_at             timestamptz NOT NULL,
    finish_at            timestamptz,
    withdraw_at          timestamptz,
    manual_finished_at   timestamptz
);
