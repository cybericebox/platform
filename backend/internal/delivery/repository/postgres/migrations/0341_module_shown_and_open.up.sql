-- Showing a module and opening it are two things. Before its opening it is shown (name, lock, time) or appears only
-- then; after its end it stays readable or disappears (NULL: as its part keeps closed tasks readable).
ALTER TABLE event_exercises
    ADD COLUMN shown_before_open boolean NOT NULL DEFAULT true,
    ADD COLUMN kept_after_close  boolean;
