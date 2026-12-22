DROP FUNCTION event_rating_cells(uuid, timestamptz);
DROP TYPE event_rating_cell;

ALTER TABLE event_stages
    DROP CONSTRAINT event_stages_rating_weight_check,
    DROP COLUMN rating_weight;
