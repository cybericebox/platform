-- An event-only session must never come back as a normal one.
DELETE FROM sessions WHERE event_id IS NOT NULL;

DELETE FROM sign_in_attempts WHERE method = 'event-code';

ALTER TABLE sign_in_attempts
    DROP CONSTRAINT sign_in_attempts_method_check,
    ADD CONSTRAINT sign_in_attempts_method_check CHECK (method IN ('password', 'recovery-code'));

DROP TABLE IF EXISTS event_sign_in_failures;
DROP TABLE IF EXISTS event_sign_in_codes;

ALTER TABLE event_configs
    DROP COLUMN IF EXISTS sign_in_code_enabled;

DROP INDEX IF EXISTS sessions_event_id_idx;

ALTER TABLE sessions
    DROP COLUMN IF EXISTS event_id;
