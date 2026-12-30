DELETE FROM sign_in_attempts WHERE method IN ('passkey', 'google');
ALTER TABLE sign_in_attempts
    DROP CONSTRAINT sign_in_attempts_method_check,
    ADD CONSTRAINT sign_in_attempts_method_check CHECK (method IN ('password', 'recovery-code', 'event-code'));
