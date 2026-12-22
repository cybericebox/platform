-- A session limited to one event (signed in with an entry code). NULL: a normal session of the account.
ALTER TABLE sessions
    ADD COLUMN event_id uuid REFERENCES events (id) ON DELETE CASCADE;

CREATE INDEX sessions_event_id_idx ON sessions (event_id) WHERE event_id IS NOT NULL;
