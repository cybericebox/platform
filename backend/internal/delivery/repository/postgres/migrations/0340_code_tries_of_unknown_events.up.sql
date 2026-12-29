-- A try of a code at an address with no event is counted like any other, so the limits answer alike.
ALTER TABLE event_sign_in_failures
    DROP CONSTRAINT event_sign_in_failures_event_id_fkey;
