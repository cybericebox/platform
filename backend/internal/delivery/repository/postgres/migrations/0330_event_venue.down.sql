ALTER TABLE event_configs
    DROP CONSTRAINT IF EXISTS event_configs_online_no_code_check,
    DROP COLUMN IF EXISTS venue;
