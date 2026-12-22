DROP TABLE IF EXISTS fair_play_reports;
ALTER TABLE fair_play_case_decisions DROP COLUMN IF EXISTS restore, DROP COLUMN IF EXISTS target_user_id, DROP COLUMN IF EXISTS target_team_id;
ALTER TABLE event_teams DROP COLUMN IF EXISTS hidden_before_exclusion, DROP COLUMN IF EXISTS excluded_at, DROP COLUMN IF EXISTS suspended_at;
