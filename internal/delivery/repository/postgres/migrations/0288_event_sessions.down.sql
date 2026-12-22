-- An event-only session must never come back as a normal one.
DELETE FROM sessions WHERE event_id IS NOT NULL;

DROP INDEX IF EXISTS sessions_event_id_idx;

ALTER TABLE sessions
    DROP COLUMN IF EXISTS event_id;
