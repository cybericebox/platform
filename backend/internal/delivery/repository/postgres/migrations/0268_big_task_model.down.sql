DROP TABLE IF EXISTS event_exercise_after;

ALTER TABLE event_exercises
    DROP CONSTRAINT IF EXISTS event_exercises_id_event_key,
    DROP CONSTRAINT IF EXISTS event_exercises_close_after_open_check,
    DROP CONSTRAINT IF EXISTS event_exercises_open_mode_check,
    DROP CONSTRAINT IF EXISTS event_exercises_opened_at_check,
    DROP COLUMN IF EXISTS opened_at,
    DROP COLUMN IF EXISTS close_at,
    DROP COLUMN IF EXISTS open_at,
    DROP COLUMN IF EXISTS open_mode,
    DROP COLUMN IF EXISTS sort_order;

DROP INDEX IF EXISTS challenge_attempts_review_idx;
ALTER TABLE challenge_attempts DROP COLUMN IF EXISTS reviewed;

ALTER TABLE exercise_versions
    DROP CONSTRAINT IF EXISTS exercise_versions_narrative_check,
    DROP COLUMN IF EXISTS narrative;
