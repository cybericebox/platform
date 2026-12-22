ALTER TABLE fair_play_case_facts DROP CONSTRAINT IF EXISTS fair_play_case_facts_kind_check;
ALTER TABLE fair_play_case_facts ADD CONSTRAINT fair_play_case_facts_kind_check CHECK (kind IN ('foreign_flag_sent', 'rare_wrong_shared'));
DROP TABLE IF EXISTS fair_play_reports;
ALTER TABLE fair_play_case_decisions DROP COLUMN IF EXISTS restore, DROP COLUMN IF EXISTS target_user_id, DROP COLUMN IF EXISTS target_team_id;
ALTER TABLE event_teams DROP COLUMN IF EXISTS hidden_before_exclusion, DROP COLUMN IF EXISTS excluded_at, DROP COLUMN IF EXISTS suspended_at;
