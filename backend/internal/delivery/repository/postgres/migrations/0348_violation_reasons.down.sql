-- Rows only the new schema can hold go first (their facts and decisions go with them).
DELETE FROM fair_play_cases WHERE rule = 'no_work';
DELETE FROM fair_play_case_facts WHERE kind = 'solved_without_work';

ALTER TABLE fair_play_cases
    DROP CONSTRAINT fair_play_cases_rule_check,
    ADD CONSTRAINT fair_play_cases_rule_check CHECK (rule IN ('foreign_flag', 'rare_wrong', 'report', 'manual'));

ALTER TABLE fair_play_case_facts
    DROP CONSTRAINT fair_play_case_facts_kind_check,
    ADD CONSTRAINT fair_play_case_facts_kind_check CHECK (kind IN ('foreign_flag_sent', 'rare_wrong_shared', 'report_filed'));
