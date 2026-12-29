-- "This task is wrong": a note an organiser leaves on a task they met in their event. It changes nothing for participants.
-- It is about the task of one version of one module of the catalogue, so it outlives the event: no foreign key to it.
CREATE TABLE exercise_task_flags
(
    id                  uuid        PRIMARY KEY,
    exercise_id         uuid        NOT NULL,
    exercise_version_id uuid        NOT NULL,
    task_id             uuid        NOT NULL,
    event_id            uuid        NOT NULL,
    -- The name of the event as it was, so the catalogue can still say where this was found once the event is gone.
    event_name          text        NOT NULL,
    event_challenge_id  uuid        NOT NULL,
    comment             text        NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 500),
    marked_by           uuid        REFERENCES users (id) ON DELETE SET NULL,
    marked_at           timestamptz NOT NULL,
    cleared_by          uuid        REFERENCES users (id) ON DELETE SET NULL,
    cleared_at          timestamptz
);

-- One standing mark per task of an event and version; the ones taken off stay as history.
CREATE UNIQUE INDEX exercise_task_flags_standing_idx
    ON exercise_task_flags (event_id, event_challenge_id, exercise_version_id) WHERE cleared_at IS NULL;
CREATE INDEX exercise_task_flags_exercise_idx ON exercise_task_flags (exercise_id, task_id);
