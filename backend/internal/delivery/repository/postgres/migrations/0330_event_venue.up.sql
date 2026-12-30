-- Where the event takes place. The sign-in by entry code is for people in the room, so an online event has none.
ALTER TABLE event_configs
    ADD COLUMN venue text NOT NULL DEFAULT 'online' CONSTRAINT event_configs_venue_check CHECK (venue IN ('online', 'onsite', 'hybrid'));

-- An event that has the entry code on has people in the room.
UPDATE event_configs
SET venue = 'onsite'
WHERE sign_in_code_enabled;

ALTER TABLE event_configs
    ADD CONSTRAINT event_configs_online_no_code_check CHECK (venue <> 'online' OR NOT sign_in_code_enabled);
