-- Where cyber-brain serves a chat session, as it answered when the session was opened. It names a place, not a person.
CREATE TABLE assistant_sessions
(
    session_id text        NOT NULL PRIMARY KEY,
    endpoint   text        NOT NULL,
    created_at timestamptz NOT NULL
);
CREATE INDEX assistant_sessions_created_at_idx ON assistant_sessions (created_at);
