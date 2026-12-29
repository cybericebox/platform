-- An event's time is a list of parts. Publication and closing (withdraw_at, NULL = never) are the event's own; between
-- them stands a list of parts (event_stages), always at least one once the schedule is set. The event starts when the
-- first part opens and ends when the last one closes. Only the last part may have no end: it stays open until closing.
-- The number 0329 leaves 0327 and 0328 to branches that were open when this one was written.
--
-- A set of tasks without a part belongs to the whole event, as before: it is open from the start to the end of the
-- event, including the breaks between parts.

-- 1. A part may have no name and no end; it no longer follows the event dates, the event follows it.
ALTER TABLE event_stages
    DROP CONSTRAINT event_stages_name_check,
    ADD CONSTRAINT event_stages_name_check CHECK (char_length(name) <= 100),
    ALTER COLUMN closes_at DROP NOT NULL,
    DROP COLUMN opens_with_event,
    DROP COLUMN closes_with_event;

DROP INDEX event_stages_event_name_idx;
CREATE UNIQUE INDEX event_stages_event_name_idx ON event_stages (event_id, lower(btrim(name))) WHERE btrim(name) <> '';

-- A part with no end is open once it has begun.
CREATE OR REPLACE FUNCTION event_part_phase(opens_at timestamptz, closes_at timestamptz, start_mode smallint, started_at timestamptz, at timestamptz)
    RETURNS smallint
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT CASE WHEN opens_at IS NULL THEN 1
            WHEN NOT event_started(opens_at, start_mode, started_at, at) THEN 0
            WHEN closes_at IS NULL OR at < closes_at THEN 1
            ELSE 3 END::smallint
$$;

-- With an open last part the end of the event is its closing, so the two may be the same moment.
ALTER TABLE events
    DROP CONSTRAINT events_lifecycle_times_check,
    ADD CONSTRAINT events_lifecycle_times_check CHECK (
        start_at >= publish_at
        AND (finish_at IS NULL OR finish_at > start_at)
        AND (withdraw_at IS NULL OR (finish_at IS NOT NULL AND withdraw_at >= finish_at))
        AND (manual_finished_at IS NULL
            OR (manual_finished_at >= start_at
                AND (withdraw_at IS NULL OR manual_finished_at < withdraw_at)))
    );

-- 2. Every event with a schedule gets its first part, without a name, from its own start and end. Sets of tasks stay
-- without a part. An archived event had its dates collapsed to the archive instant, so its part takes the dates the
-- archive kept, and a restore brings the same schedule back.
INSERT INTO event_stages (id, event_id, name, opens_at, closes_at, start_mode, started_at, planned_opens_at, planned_closes_at,
                          countdown_seconds, created_at, updated_at)
SELECT gen_random_uuid(), e.id, '', w.start_at, w.finish_at,
       CASE WHEN a.event_id IS NULL THEN e.start_mode ELSE 0 END,
       CASE WHEN a.event_id IS NULL THEN e.started_at END,
       CASE WHEN a.event_id IS NULL THEN e.planned_start_at END,
       CASE WHEN a.event_id IS NULL THEN e.planned_finish_at END,
       e.countdown_seconds, now(), now()
FROM events e
         LEFT JOIN event_archive_snapshots a ON a.event_id = e.id AND a.lifecycle_configured AND e.archive_at <= now()
         CROSS JOIN LATERAL (SELECT COALESCE(a.start_at, e.start_at) AS start_at,
                                    CASE WHEN a.event_id IS NULL THEN e.finish_at ELSE a.finish_at END AS finish_at) w
WHERE e.lifecycle_configured
  -- An event archived before its schedule was set has only the collapsed dates of the archive: no part to keep.
  AND NOT EXISTS (SELECT 1 FROM event_archive_snapshots u WHERE u.event_id = e.id AND NOT u.lifecycle_configured AND e.archive_at <= now())
  AND NOT EXISTS (SELECT 1 FROM event_stages s WHERE s.event_id = e.id);

-- 3. The one writer of the event's start and end (and of the start-by-button columns, which are the first part's): the
-- database itself. Whatever a statement puts there, an event with parts keeps what its parts say. An archive cuts the
-- window at the archive instant and leaves the parts as they are, so a restore loses nothing.
CREATE FUNCTION events_window_from_parts() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    first_part event_stages%ROWTYPE;
    last_part  event_stages%ROWTYPE;
    finish     timestamptz;
BEGIN
    -- Until the schedule is set the dates are placeholders the platform keeps.
    IF NOT NEW.lifecycle_configured THEN
        RETURN NEW;
    END IF;
    SELECT * INTO first_part FROM event_stages WHERE event_id = NEW.id ORDER BY opens_at, id LIMIT 1;
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;
    SELECT * INTO last_part FROM event_stages WHERE event_id = NEW.id ORDER BY opens_at DESC, id DESC LIMIT 1;

    NEW.start_at := first_part.opens_at;
    finish := COALESCE(last_part.closes_at, NEW.withdraw_at);
    -- An archive closes the event one microsecond after its instant; only then is the window cut there.
    IF NEW.withdraw_at = NEW.archive_at + interval '1 microsecond' THEN
        NEW.start_at := LEAST(first_part.opens_at, NEW.archive_at - interval '1 microsecond');
        finish := NEW.archive_at;
    END IF;
    NEW.finish_at := finish;
    NEW.start_mode := first_part.start_mode;
    NEW.started_at := first_part.started_at;
    NEW.planned_start_at := first_part.planned_opens_at;
    NEW.planned_finish_at := CASE
                                 WHEN first_part.started_at IS NULL THEN NULL
                                 WHEN first_part.id = last_part.id THEN first_part.planned_closes_at
                                 ELSE finish END;
    NEW.countdown_seconds := first_part.countdown_seconds;
    RETURN NEW;
END;
$$;

CREATE TRIGGER events_window_from_parts
    BEFORE INSERT OR UPDATE
    ON events
    FOR EACH ROW
EXECUTE FUNCTION events_window_from_parts();

-- A change of the parts alone reaches the event at commit, after whatever else the transaction wrote to it.
CREATE FUNCTION event_stages_refresh_window() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    UPDATE events SET start_at = start_at WHERE id = COALESCE(NEW.event_id, OLD.event_id);
    RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER event_stages_refresh_window
    AFTER INSERT OR UPDATE OR DELETE
    ON event_stages
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION event_stages_refresh_window();

-- Bring the existing events in line with their parts.
UPDATE events e
SET start_at = e.start_at
WHERE EXISTS (SELECT 1 FROM event_stages s WHERE s.event_id = e.id);
