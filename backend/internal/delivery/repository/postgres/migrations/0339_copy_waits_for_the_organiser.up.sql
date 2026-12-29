-- A copied event never publishes by itself: its publication is held until the organiser saves the schedule.
ALTER TABLE events
    ADD COLUMN publish_unchecked boolean NOT NULL DEFAULT false;
