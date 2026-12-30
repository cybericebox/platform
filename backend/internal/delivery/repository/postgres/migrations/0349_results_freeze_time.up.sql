-- The freeze starts either minutes before the finish or at a fixed time (the only way for an event without an end).
ALTER TABLE event_configs
    ADD COLUMN results_freeze_start_mode text NOT NULL DEFAULT 'before_finish'
        CONSTRAINT event_configs_results_freeze_start_mode_check
        CHECK (results_freeze_start_mode IN ('before_finish', 'at_time')),
    -- Read only in the at_time mode; in the other one the last value is kept, so switching back restores it.
    ADD COLUMN results_freeze_at timestamptz;

-- What a team sees of its own work is now only "the last answer is shown or not": the hidden level (minimal) stays,
-- the history level (full) becomes the shown one.
UPDATE event_configs SET team_detail = 'normal' WHERE team_detail = 'full';
UPDATE event_stages SET team_detail = 'normal' WHERE team_detail = 'full';
