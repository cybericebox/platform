-- Fair play: the texts and facts of a finished event are erased after their retention period (the retention job); who,
-- what kind, the outcome, the date and the links stay.

-- When the texts of a case were erased: the pages tell an erased text from one that was never written. A new decision or a
-- refreshed case clears it.
ALTER TABLE fair_play_cases
    ADD COLUMN texts_erased_at timestamptz;

-- An erased report has an empty body; the application still refuses to send one.
ALTER TABLE fair_play_reports
    DROP CONSTRAINT fair_play_reports_body_check,
    ADD CONSTRAINT fair_play_reports_body_check CHECK (char_length(body) <= 2000);

-- The reason of a manual decision made by a fair play case is a copy of its text and is erased with it.
ALTER TABLE challenge_attempt_decisions
    DROP CONSTRAINT challenge_attempt_decisions_reason_check;
