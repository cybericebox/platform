UPDATE event_configs SET board_view = 1 WHERE board_view = 2;
ALTER TABLE event_configs DROP CONSTRAINT event_configs_board_view_check;
ALTER TABLE event_configs ADD CONSTRAINT event_configs_board_view_check CHECK (board_view IN (0, 1));
