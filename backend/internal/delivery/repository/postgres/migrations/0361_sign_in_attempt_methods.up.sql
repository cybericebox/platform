-- Sign-ins by passkey and by Google are journalled like the others.
ALTER TABLE sign_in_attempts
    DROP CONSTRAINT sign_in_attempts_method_check,
    ADD CONSTRAINT sign_in_attempts_method_check CHECK (method IN ('password', 'recovery-code', 'event-code', 'passkey', 'google'));
