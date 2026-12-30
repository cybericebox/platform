CREATE OR REPLACE FUNCTION event_live_screens_first() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    INSERT INTO event_live_screens (id, event_id, position, name) VALUES (gen_random_uuid(), NEW.id, 0, 'Екран 1');
    RETURN NEW;
END
$$;

DELETE FROM event_live_screens WHERE standard;
DROP FUNCTION event_live_screens_standard_layout();

ALTER TABLE event_live_screens
    DROP COLUMN shown_to_participants,
    DROP COLUMN published,
    DROP COLUMN standard,
    DROP COLUMN format;
