UPDATE event_configs SET results_freeze_minutes = 1440 WHERE results_freeze_minutes > 1440;
ALTER TABLE event_configs
    DROP CONSTRAINT event_configs_results_freeze_minutes_check,
    ADD CONSTRAINT event_configs_results_freeze_minutes_check CHECK (results_freeze_minutes BETWEEN 1 AND 1440);
