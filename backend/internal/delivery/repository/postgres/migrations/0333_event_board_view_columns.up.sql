-- A third view of the participant board: 2 tiles in columns (up to four modules side by side).
ALTER TABLE event_configs DROP CONSTRAINT event_configs_board_view_check;
ALTER TABLE event_configs ADD CONSTRAINT event_configs_board_view_check CHECK (board_view IN (0, 1, 2));
