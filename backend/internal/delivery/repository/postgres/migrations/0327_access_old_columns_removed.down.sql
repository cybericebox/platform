-- The old places come back holding what the grants hold now, as the schema of 0312 has them.
ALTER TABLE users
    ADD COLUMN role varchar(64) NOT NULL DEFAULT 'user';

UPDATE users u
SET role = coalesce((SELECT g.role_key
                     FROM access_grants g
                     WHERE g.subject_type = 'user'
                       AND g.subject_id = u.id
                       AND g.role_key IN ('super_admin', 'admin', 'admin_viewer')
                     ORDER BY array_position(ARRAY ['super_admin', 'admin', 'admin_viewer'], g.role_key)
                     LIMIT 1), 'user');

CREATE TABLE event_managers
(
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    role       smallint    NOT NULL,
    created_at timestamptz NOT NULL,
    PRIMARY KEY (event_id, user_id),
    CONSTRAINT event_managers_role_check CHECK (role IN (0, 1, 2))
);

CREATE INDEX event_managers_user_id_idx ON event_managers (user_id, event_id);

INSERT INTO event_managers (event_id, user_id, role, created_at)
SELECT DISTINCT ON (g.event_id, g.subject_id) g.event_id,
                                              g.subject_id,
                                              CASE g.role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END AS role,
                                              g.granted_at
FROM event_access_grants g
WHERE g.subject_type = 'user'
  AND g.role_key IN ('event_owner', 'event_moderator', 'event_observer')
ORDER BY g.event_id, g.subject_id, role;
