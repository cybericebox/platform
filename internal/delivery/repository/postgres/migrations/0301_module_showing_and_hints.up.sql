-- The one switch of hints is on the tasks: an event that hid them for every task in the settings keeps them hidden
-- on each task, and the setting goes away.
UPDATE event_challenges ec
SET hints_enabled = false
FROM event_exercises ee
JOIN event_configs c ON c.event_id = ee.event_id
WHERE ee.id = ec.event_exercise_id
  AND c.hints_disabled;

ALTER TABLE event_configs
    DROP COLUMN hints_disabled;

-- One setting says when a module shows: open_mode 0 at the start (of its part or of the event), 1 at open_at, 2 by the
-- button, 3 open_after_seconds after the start, 4 not chosen (never shows). It goes away at close_at, or
-- close_after_seconds after it showed, or with the end of the event.
ALTER TABLE event_exercises
    ADD COLUMN open_after_seconds  integer,
    ADD COLUMN close_after_seconds integer,
    DROP CONSTRAINT event_exercises_open_mode_check;

-- The old second flag: a module none of whose tasks was shown is "not chosen"; its tasks are shown together with it.
UPDATE event_exercises ee
SET open_mode = 4,
    open_at   = NULL,
    opened_at = NULL
WHERE NOT EXISTS (SELECT 1 FROM event_challenges ec WHERE ec.event_exercise_id = ee.id AND ec.published);

UPDATE event_challenges ec
SET published = true
FROM event_exercises ee
WHERE ee.id = ec.event_exercise_id
  AND ee.open_mode = 4;

ALTER TABLE event_exercises
    ALTER COLUMN open_mode SET DEFAULT 4,
    ADD CONSTRAINT event_exercises_open_mode_check CHECK (
        open_mode BETWEEN 0 AND 4
            AND (open_at IS NOT NULL) = (open_mode = 1)
            AND (open_after_seconds IS NOT NULL) = (open_mode = 3)
        ),
    ADD CONSTRAINT event_exercises_open_after_check CHECK (open_after_seconds > 0),
    ADD CONSTRAINT event_exercises_close_after_check CHECK (close_after_seconds > 0),
    ADD CONSTRAINT event_exercises_one_close_check CHECK (close_at IS NULL OR close_after_seconds IS NULL);

-- What relative times count from: the real start of the part of the module, or of the event when it has no part. NULL
-- while a start by the button is not pressed. Read, never stored: a moved start moves everything, an extension nothing.
CREATE FUNCTION event_exercise_base(p_event uuid, p_stage uuid)
    RETURNS timestamptz
    LANGUAGE sql STABLE
AS
$$
SELECT CASE
           WHEN p_stage IS NULL THEN
               (SELECT e.start_at FROM events e
                WHERE e.id = p_event AND e.lifecycle_configured AND (e.start_mode = 0 OR e.started_at IS NOT NULL))
           ELSE
               (SELECT s.opens_at FROM event_stages s
                WHERE s.id = p_stage AND (s.start_mode = 0 OR s.started_at IS NOT NULL))
           END
$$;

-- The moment the module shows; NULL when it is not known yet or never comes.
CREATE FUNCTION event_exercise_shown_at(p_event uuid, p_stage uuid, p_mode smallint, p_open_at timestamptz,
                                        p_after integer, p_opened_at timestamptz)
    RETURNS timestamptz
    LANGUAGE sql STABLE
AS
$$
SELECT CASE
           WHEN base.at IS NULL THEN NULL
           WHEN p_mode = 0 THEN base.at
           WHEN p_mode = 1 THEN GREATEST(base.at, p_open_at)
           WHEN p_mode = 2 AND p_opened_at IS NOT NULL THEN GREATEST(base.at, p_opened_at)
           WHEN p_mode = 3 THEN base.at + make_interval(secs => p_after)
           END
FROM (SELECT event_exercise_base(p_event, p_stage) AS at) base
$$;

-- The opening time the rule of task access reads: the chosen date, or the relative one counted from the start.
CREATE FUNCTION event_exercise_opens_at(p_event uuid, p_stage uuid, p_mode smallint, p_open_at timestamptz, p_after integer)
    RETURNS timestamptz
    LANGUAGE sql STABLE
AS
$$
SELECT CASE
           WHEN p_mode = 1 THEN p_open_at
           WHEN p_mode = 3 THEN event_exercise_base(p_event, p_stage) + make_interval(secs => p_after)
           END
$$;

-- The moment the module goes away: a date, or a time after it showed; NULL lives to the end of the event.
CREATE FUNCTION event_exercise_closes_at(p_close_at timestamptz, p_close_after integer, p_shown_at timestamptz)
    RETURNS timestamptz
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT COALESCE(p_close_at, p_shown_at + make_interval(secs => p_close_after))
$$;

-- What the organisers were told about the modules of which start.
CREATE TABLE event_module_notice_states
(
    event_id       uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
    day_sent_for   timestamptz,
    hour_sent_for  timestamptz,
    start_sent_for timestamptz
);

-- Organiser-facing and platform-owned: in-app and email on.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
VALUES ('event.modules.unscheduled', 'in_app', true, '{"kind":"signal_subject"}'::jsonb),
       ('event.modules.unscheduled', 'email', true, '{"kind":"signal_subject"}'::jsonb),
       ('event.modules.none_visible', 'in_app', true, '{"kind":"signal_subject"}'::jsonb),
       ('event.modules.none_visible', 'email', true, '{"kind":"signal_subject"}'::jsonb)
ON CONFLICT (signal_type, channel) DO NOTHING;
