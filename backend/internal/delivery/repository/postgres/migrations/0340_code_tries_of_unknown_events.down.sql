DELETE FROM event_sign_in_failures WHERE event_id NOT IN (SELECT id FROM events);
ALTER TABLE event_sign_in_failures
    ADD CONSTRAINT event_sign_in_failures_event_id_fkey FOREIGN KEY (event_id) REFERENCES events (id) ON DELETE CASCADE;
