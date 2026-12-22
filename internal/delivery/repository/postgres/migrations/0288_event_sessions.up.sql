-- A session limited to one event (signed in with an entry code). NULL: a normal session of the account.
ALTER TABLE sessions
    ADD COLUMN event_id uuid REFERENCES events (id) ON DELETE CASCADE;

CREATE INDEX sessions_event_id_idx ON sessions (event_id) WHERE event_id IS NOT NULL;

-- The entry code of an event: off unless the organizer switches it on.
ALTER TABLE event_configs
    ADD COLUMN sign_in_code_enabled boolean NOT NULL DEFAULT false;

-- One live code per person and event: issuing a new one replaces it. Only the keyed hash of the code is stored.
CREATE TABLE event_sign_in_codes
(
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash  text        NOT NULL,
    issued_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (event_id, user_id),
    UNIQUE (event_id, code_hash)
);

-- Wrong tries of the last minute, for the limits that hold across instances. The browser and the address are keyed
-- hashes, not the values.
CREATE TABLE event_sign_in_failures
(
    event_id     uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    browser_hash text        NOT NULL,
    address_hash text        NOT NULL,
    created_at   timestamptz NOT NULL
);

CREATE INDEX event_sign_in_failures_event_idx ON event_sign_in_failures (event_id, created_at);
CREATE INDEX event_sign_in_failures_created_at_idx ON event_sign_in_failures (created_at);

ALTER TABLE sign_in_attempts
    DROP CONSTRAINT sign_in_attempts_method_check,
    ADD CONSTRAINT sign_in_attempts_method_check CHECK (method IN ('password', 'recovery-code', 'event-code'));
