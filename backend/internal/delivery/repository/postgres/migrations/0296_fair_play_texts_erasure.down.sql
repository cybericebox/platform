-- The old checks come back without looking at the rows erased meanwhile.
ALTER TABLE challenge_attempt_decisions
    ADD CONSTRAINT challenge_attempt_decisions_reason_check CHECK (length(btrim(reason)) > 0) NOT VALID;

ALTER TABLE fair_play_reports
    DROP CONSTRAINT fair_play_reports_body_check,
    ADD CONSTRAINT fair_play_reports_body_check CHECK (char_length(body) BETWEEN 1 AND 2000) NOT VALID;

ALTER TABLE fair_play_cases
    DROP COLUMN texts_erased_at;
