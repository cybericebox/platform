-- A chat session belongs to the person who opened it, and only they may use it. Sessions opened before this have no known
-- author, so nobody could open them again: they are forgotten here (the brain ends them on its own).
DELETE FROM assistant_sessions;
ALTER TABLE assistant_sessions
    ADD COLUMN user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE;
CREATE INDEX assistant_sessions_user_id_idx ON assistant_sessions (user_id);
