DELETE FROM platform_signal_notification_defaults
WHERE signal_type = 'event.publication.held';

ALTER TABLE events
    DROP COLUMN publish_held_at;
