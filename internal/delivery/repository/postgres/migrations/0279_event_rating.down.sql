UPDATE event_stage_teams SET reason_code = 'manual' WHERE reason_code = 'top_of_rating';
ALTER TABLE event_stage_teams
    DROP CONSTRAINT event_stage_teams_reason_code_check,
    ADD CONSTRAINT event_stage_teams_reason_code_check CHECK (reason_code IN ('manual', 'took_part', 'all_of_part'));

DROP FUNCTION event_rating_cells(uuid, timestamptz);
DROP TYPE event_rating_cell;

ALTER TABLE event_stages
    DROP CONSTRAINT event_stages_rating_weight_check,
    DROP COLUMN rating_weight;
