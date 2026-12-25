UPDATE notification_dispatch_targets SET status = 'done' WHERE status = 'skipped';

ALTER TABLE notification_dispatch_targets
    DROP COLUMN reason_code,
    DROP COLUMN fallback_reason_code;
