-- Wave 1 of the event redesign: the model of the big task.
--
-- 1. A version of an exercise carries its narrative: a cover image and a story. One JSON object so a copy of a version (draft from published, checkpoint, restore, fork) moves it with one
--    column: {"cover": "<file id>", "story": <rich text>}; a missing key is "none".
ALTER TABLE exercise_versions
    ADD COLUMN narrative jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD CONSTRAINT exercise_versions_narrative_check CHECK (jsonb_typeof(narrative) = 'object');

-- 2. An answer given to a question of the kind "reviewed": a person decides about it (or it was accepted at once). The
--    verdict is the existing attempt decision; the flag only lets the queue of the reviewer find these attempts.
ALTER TABLE challenge_attempts
    ADD COLUMN reviewed boolean NOT NULL DEFAULT false;

CREATE INDEX challenge_attempts_review_idx ON challenge_attempts (event_id, received_at DESC) WHERE reviewed;

-- 3. The place of a big task in the event: its order, how it opens (0 with its part, 1 at a time, 2 by the button),
--    when it closes, and the big tasks it comes after.
ALTER TABLE event_exercises
    ADD COLUMN sort_order integer     NOT NULL DEFAULT 0,
    ADD COLUMN open_mode  smallint    NOT NULL DEFAULT 0,
    ADD COLUMN open_at    timestamptz,
    ADD COLUMN close_at   timestamptz,
    -- When the organizer pressed the button: NULL = not pressed. Only the mode "by the button" has it; the press is written
    -- by the part of the event that owns the button, the placement never sets it.
    ADD COLUMN opened_at  timestamptz,
    ADD CONSTRAINT event_exercises_open_mode_check CHECK (
        (open_mode = 1 AND open_at IS NOT NULL) OR (open_mode IN (0, 2) AND open_at IS NULL)
    ),
    ADD CONSTRAINT event_exercises_opened_at_check CHECK (opened_at IS NULL OR open_mode = 2),
    ADD CONSTRAINT event_exercises_close_after_open_check CHECK (open_at IS NULL OR close_at IS NULL OR open_at < close_at),
    -- The target of the composite keys of event_exercise_after: a set can only wait for a set of its own event.
    ADD CONSTRAINT event_exercises_id_event_key UNIQUE (id, event_id);

CREATE TABLE event_exercise_after
(
    event_id          uuid NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    event_exercise_id uuid NOT NULL,
    after_id          uuid NOT NULL,
    PRIMARY KEY (event_exercise_id, after_id),
    CONSTRAINT event_exercise_after_self_check CHECK (event_exercise_id <> after_id),
    CONSTRAINT event_exercise_after_set_fkey FOREIGN KEY (event_exercise_id, event_id)
        REFERENCES event_exercises (id, event_id) ON DELETE CASCADE,
    CONSTRAINT event_exercise_after_after_fkey FOREIGN KEY (after_id, event_id)
        REFERENCES event_exercises (id, event_id) ON DELETE CASCADE
);

CREATE INDEX event_exercise_after_after_idx ON event_exercise_after (after_id);
CREATE INDEX event_exercise_after_event_idx ON event_exercise_after (event_id);
