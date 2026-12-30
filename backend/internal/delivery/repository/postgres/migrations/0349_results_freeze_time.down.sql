-- The history level is not restored: it cannot be told from the shown last answer.
ALTER TABLE event_configs
    DROP COLUMN results_freeze_at,
    DROP COLUMN results_freeze_start_mode;
