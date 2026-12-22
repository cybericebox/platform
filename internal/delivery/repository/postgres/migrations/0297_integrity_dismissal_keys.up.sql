-- A dismissal of a shared wrong value kept the value a participant sent. It keeps the SHA-256 of the value from now on
-- (DismissalKey); the stored values are already trimmed and lower-cased, so the hash of each matches what the code compares.
UPDATE integrity_dismissals
SET key = encode(sha256(convert_to(key, 'UTF8')), 'hex')
WHERE kind = 'shared_wrong';
