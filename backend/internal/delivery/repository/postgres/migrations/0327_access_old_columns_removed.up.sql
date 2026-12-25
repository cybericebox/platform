-- The grant tables are the only record of who holds which role since 0311, which compared the old places with them and
-- stopped their copying. What is left of the old places is dropped.
DROP TABLE event_managers;

ALTER TABLE users
    DROP COLUMN role;
