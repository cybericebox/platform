-- A screen has a kind of board and is published or a draft; every event has the standard «results page» screen, and
-- exactly one published screen is the one participants see (the standard one until the organizers move the mark).
ALTER TABLE event_live_screens
    ADD COLUMN format text NOT NULL DEFAULT 'rating'
        CONSTRAINT event_live_screens_format_check CHECK (format IN ('rating', 'ad', 'koth')),
    ADD COLUMN standard boolean NOT NULL DEFAULT false,
    ADD COLUMN published boolean NOT NULL DEFAULT false,
    ADD COLUMN shown_to_participants boolean NOT NULL DEFAULT false;

-- The screens that exist are on air already.
UPDATE event_live_screens SET published = true;

ALTER TABLE event_live_screens
    ADD CONSTRAINT event_live_screens_standard_published_check CHECK (published OR NOT standard),
    ADD CONSTRAINT event_live_screens_shown_published_check CHECK (published OR NOT shown_to_participants);

CREATE UNIQUE INDEX event_live_screens_one_standard_idx ON event_live_screens (event_id) WHERE standard;
CREATE UNIQUE INDEX event_live_screens_one_shown_idx ON event_live_screens (event_id) WHERE shown_to_participants;

-- The standard screen starts as the built-in results page looked.
CREATE OR REPLACE FUNCTION event_live_screens_standard_layout() RETURNS jsonb
    LANGUAGE sql IMMUTABLE AS
$$
SELECT '{"version":1,"theme":"light","aspect":"4:3","refreshSeconds":5,"screen":{"width":1440,"height":1080,"anchor":"full","textScale":1},"grid":{"cols":12,"rows":12},"widgets":[{"id":"chart","type":"chart","x":1,"y":1,"w":12,"h":5,"props":{"lines":10}},{"id":"table","type":"table","x":1,"y":6,"w":12,"h":7,"props":{}}]}'::jsonb
$$;

INSERT INTO event_live_screens (id, event_id, position, name, layout, standard, published, shown_to_participants)
SELECT gen_random_uuid(), e.id,
       (SELECT coalesce(max(s.position) + 1, 0) FROM event_live_screens AS s WHERE s.event_id = e.id),
       'Сторінка результатів', event_live_screens_standard_layout(), true, true, true
FROM events AS e;

CREATE OR REPLACE FUNCTION event_live_screens_first() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    INSERT INTO event_live_screens (id, event_id, position, name, published)
    VALUES (gen_random_uuid(), NEW.id, 0, 'Екран 1', true);
    INSERT INTO event_live_screens (id, event_id, position, name, layout, standard, published, shown_to_participants)
    VALUES (gen_random_uuid(), NEW.id, 1, 'Сторінка результатів', event_live_screens_standard_layout(), true, true, true);
    RETURN NEW;
END
$$;
