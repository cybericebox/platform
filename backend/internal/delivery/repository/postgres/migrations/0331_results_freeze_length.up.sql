-- A results freeze may be longer than a day: up to the length of the event (held by the use case).
ALTER TABLE event_configs
    DROP CONSTRAINT event_configs_results_freeze_minutes_check,
    ADD CONSTRAINT event_configs_results_freeze_minutes_check CHECK (results_freeze_minutes BETWEEN 1 AND 527040);
