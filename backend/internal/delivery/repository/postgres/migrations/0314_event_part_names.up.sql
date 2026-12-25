-- The names of parts that have not opened yet reach participants, guests and hall screens only when the organizer asks.
ALTER TABLE event_configs
    ADD COLUMN show_part_names_before_open boolean NOT NULL DEFAULT false;
