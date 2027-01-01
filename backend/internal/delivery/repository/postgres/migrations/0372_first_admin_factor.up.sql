-- Set only on the session that finished the set-up of the first administrator by the link of the server command: until this
-- time that session may confirm the first second factor of the account without a letter. Cleared as it is used; it ends
-- with the session.
ALTER TABLE sessions
    ADD COLUMN first_factor_until timestamptz;
