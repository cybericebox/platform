ALTER TABLE event_configs DROP COLUMN IF EXISTS board_view;
DROP FUNCTION IF EXISTS event_exercise_finished(uuid, uuid);
DROP TABLE IF EXISTS event_page_confirmations;
DROP TABLE IF EXISTS event_page_gates;
