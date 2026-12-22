DELETE FROM platform_signal_notification_defaults
WHERE signal_type IN ('event.modules.unscheduled', 'event.modules.none_visible');

DROP TABLE IF EXISTS event_module_notice_states;

DROP FUNCTION IF EXISTS event_exercise_closes_at(timestamptz, integer, timestamptz);
DROP FUNCTION IF EXISTS event_exercise_opens_at(uuid, uuid, smallint, timestamptz, integer);
DROP FUNCTION IF EXISTS event_exercise_shown_at(uuid, uuid, smallint, timestamptz, integer, timestamptz);
DROP FUNCTION IF EXISTS event_exercise_base(uuid, uuid);

ALTER TABLE event_exercises
    DROP CONSTRAINT event_exercises_one_close_check,
    DROP CONSTRAINT event_exercises_close_after_check,
    DROP CONSTRAINT event_exercises_open_after_check,
    DROP CONSTRAINT event_exercises_open_mode_check,
    ALTER COLUMN open_mode SET DEFAULT 0;

-- Back to two settings: a module without a chosen time becomes a hidden one that opens with its part.
UPDATE event_challenges ec
SET published = false
FROM event_exercises ee
WHERE ee.id = ec.event_exercise_id
  AND ee.open_mode = 4;

UPDATE event_exercises
SET open_mode = 0
WHERE open_mode IN (3, 4);

ALTER TABLE event_exercises
    DROP COLUMN open_after_seconds,
    DROP COLUMN close_after_seconds,
    ADD CONSTRAINT event_exercises_open_mode_check CHECK (
        (open_mode = 1 AND open_at IS NOT NULL) OR (open_mode IN (0, 2) AND open_at IS NULL)
        );

ALTER TABLE event_configs
    ADD COLUMN hints_disabled boolean NOT NULL DEFAULT false;
