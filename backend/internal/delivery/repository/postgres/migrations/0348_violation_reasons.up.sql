-- Violations have two reasons of the engine: another team's flag and a task solved without working on it. The same rare
-- wrong answers are no longer a reason: cases already decided stay, the ones still waiting are closed without a decision.
ALTER TABLE fair_play_cases
    DROP CONSTRAINT fair_play_cases_rule_check,
    ADD CONSTRAINT fair_play_cases_rule_check CHECK (rule IN ('foreign_flag', 'no_work', 'rare_wrong', 'report', 'manual'));

ALTER TABLE fair_play_case_facts
    DROP CONSTRAINT fair_play_case_facts_kind_check,
    ADD CONSTRAINT fair_play_case_facts_kind_check CHECK (kind IN ('foreign_flag_sent', 'solved_without_work', 'rare_wrong_shared', 'report_filed'));

UPDATE fair_play_cases
SET status = 'withdrawn', updated_at = now()
WHERE rule = 'rare_wrong' AND status = 'open';
