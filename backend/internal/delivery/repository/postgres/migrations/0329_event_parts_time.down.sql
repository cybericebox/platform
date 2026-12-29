DROP TRIGGER event_stages_refresh_window ON event_stages;
DROP FUNCTION event_stages_refresh_window();
DROP TRIGGER events_window_from_parts ON events;
DROP FUNCTION events_window_from_parts();

-- The unnamed parts that hold no tasks and no chosen teams are what an event without parts was before.
DELETE
FROM event_stages s
WHERE btrim(s.name) = ''
  AND NOT EXISTS (SELECT 1 FROM event_exercises ee WHERE ee.stage_id = s.id)
  AND s.participants_mode = 0;

UPDATE event_stages s
SET name = 'Part ' || left(s.id::text, 36)
WHERE btrim(s.name) = '';

UPDATE event_stages s
SET closes_at = GREATEST(COALESCE(e.finish_at, s.opens_at + interval '100 years'), s.opens_at + interval '1 microsecond')
FROM events e
WHERE e.id = s.event_id
  AND s.closes_at IS NULL;

UPDATE events
SET finish_at = finish_at - interval '1 microsecond'
WHERE withdraw_at = finish_at;

ALTER TABLE events
    DROP CONSTRAINT events_lifecycle_times_check,
    ADD CONSTRAINT events_lifecycle_times_check CHECK (
        start_at >= publish_at
        AND (finish_at IS NULL OR finish_at > start_at)
        AND (withdraw_at IS NULL OR (finish_at IS NOT NULL AND withdraw_at > finish_at))
        AND (manual_finished_at IS NULL
            OR (manual_finished_at >= start_at
                AND (withdraw_at IS NULL OR manual_finished_at < withdraw_at)))
    );

CREATE OR REPLACE FUNCTION event_part_phase(opens_at timestamptz, closes_at timestamptz, start_mode smallint, started_at timestamptz, at timestamptz)
    RETURNS smallint
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT CASE WHEN opens_at IS NULL THEN 1
            WHEN NOT event_started(opens_at, start_mode, started_at, at) THEN 0
            WHEN at < closes_at THEN 1
            ELSE 3 END::smallint
$$;

DROP INDEX event_stages_event_name_idx;
CREATE UNIQUE INDEX event_stages_event_name_idx ON event_stages (event_id, lower(btrim(name)));

ALTER TABLE event_stages
    DROP CONSTRAINT event_stages_name_check,
    ADD CONSTRAINT event_stages_name_check CHECK (btrim(name) <> '' AND char_length(name) <= 100),
    ALTER COLUMN closes_at SET NOT NULL,
    ADD COLUMN opens_with_event boolean NOT NULL DEFAULT false,
    ADD COLUMN closes_with_event boolean NOT NULL DEFAULT false;
