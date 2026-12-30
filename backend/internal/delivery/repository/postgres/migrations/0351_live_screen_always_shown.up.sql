-- 0350 keeps at most one screen marked for participants; this keeps at least one. Checked when the transaction ends, so
-- the mark moves in two statements; an event deleted with its screens has nothing to check.
CREATE OR REPLACE FUNCTION event_live_screens_keep_shown() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF EXISTS (SELECT 1 FROM events WHERE id = OLD.event_id)
        AND NOT EXISTS (SELECT 1 FROM event_live_screens WHERE event_id = OLD.event_id AND shown_to_participants) THEN
        RAISE EXCEPTION 'event % has no live screen for participants', OLD.event_id
            USING ERRCODE = 'check_violation', CONSTRAINT = 'event_live_screens_has_shown';
    END IF;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER event_live_screens_has_shown
    AFTER UPDATE OF shown_to_participants OR DELETE
    ON event_live_screens
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION event_live_screens_keep_shown();
