-- A session limited to one event (signed in with an entry code). NULL: a normal session of the account.
ALTER TABLE sessions
    ADD COLUMN event_id uuid REFERENCES events (id) ON DELETE CASCADE;

CREATE INDEX sessions_event_id_idx ON sessions (event_id) WHERE event_id IS NOT NULL;

-- The entry code of an event: off unless the organizer switches it on.
ALTER TABLE event_configs
    ADD COLUMN sign_in_code_enabled boolean NOT NULL DEFAULT false;

-- One live code per person and event: issuing a new one replaces it. Only the keyed hash of the code is stored.
CREATE TABLE event_sign_in_codes
(
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    code_hash  text        NOT NULL,
    issued_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL,
    expires_at timestamptz NOT NULL,
    PRIMARY KEY (event_id, user_id),
    UNIQUE (event_id, code_hash)
);

-- Wrong tries of the last minute, for the limits that hold across instances. The browser and the address are keyed
-- hashes, not the values.
CREATE TABLE event_sign_in_failures
(
    event_id     uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    browser_hash text        NOT NULL,
    address_hash text        NOT NULL,
    created_at   timestamptz NOT NULL
);

CREATE INDEX event_sign_in_failures_event_idx ON event_sign_in_failures (event_id, created_at);
CREATE INDEX event_sign_in_failures_created_at_idx ON event_sign_in_failures (created_at);

ALTER TABLE sign_in_attempts
    DROP CONSTRAINT sign_in_attempts_method_check,
    ADD CONSTRAINT sign_in_attempts_method_check CHECK (method IN ('password', 'recovery-code', 'event-code'));

-- The purge of unconfirmed accounts keeps a participant of an event until 30 days after the event is over (finished,
-- withdrawn or archived): they may be playing with an entry code.
CREATE OR REPLACE FUNCTION purge_unconfirmed_accounts(created_before timestamptz, now_at timestamptz, batch_size integer)
    RETURNS integer
    LANGUAGE plpgsql AS
$$
DECLARE
    ids    uuid[];
    purged integer;
BEGIN
    SELECT array_agg(batch.id)
    INTO ids
    FROM (SELECT u.id
          FROM users u
          WHERE u.status = 'incomplete'
            AND u.deleted_at IS NULL
            -- the clock runs from creation or the last (re)sent invitation
            AND GREATEST(u.created_at, COALESCE(u.invitation_sent_at, u.created_at)) < created_before
            -- never true for an account that never signed in; kept so a
            -- restricting reference can never fail the whole batch
            -- a person who takes part in an event stays while it is not over, and 30 days after
            AND NOT EXISTS (SELECT 1
                            FROM event_participants p
                                     JOIN events e ON e.id = p.event_id
                            WHERE p.user_id = u.id
                              AND p.status = 2
                              AND COALESCE(LEAST(e.manual_finished_at, e.finish_at, e.withdraw_at, e.archive_at),
                                           'infinity'::timestamptz) > now_at - interval '30 days')
            AND NOT EXISTS (SELECT 1 FROM challenge_attempts a WHERE a.user_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM challenge_attempt_decisions d WHERE d.decided_by = u.id)
            AND NOT EXISTS (SELECT 1 FROM admin_audit_log l WHERE l.actor_id = u.id)
            AND NOT EXISTS (SELECT 1 FROM exercise_test_deployments x WHERE x.created_by = u.id)
          ORDER BY u.created_at, u.id
          LIMIT batch_size FOR UPDATE SKIP LOCKED) batch;
    IF ids IS NULL THEN
        RETURN 0;
    END IF;

    -- A team led by a removed account: the first confirmed member becomes
    -- captain, else the first remaining invitee (captain on accepting), else
    -- the empty team goes.
    WITH successor AS (SELECT DISTINCT ON (t.id) t.id AS team_id, p.user_id
                       FROM event_teams t
                                JOIN event_participants p ON p.team_id = t.id
                       WHERE t.captain_id = ANY (ids)
                         AND NOT p.user_id = ANY (ids)
                       ORDER BY t.id, p.created_at, p.user_id),
         promoted AS (UPDATE event_participants p
             SET team_role = 0
             FROM successor s
             WHERE p.team_id = s.team_id AND p.user_id = s.user_id)
    UPDATE event_teams t
    SET captain_id = s.user_id,
        updated_at = now_at
    FROM successor s
    WHERE t.id = s.team_id;

    UPDATE event_teams t
    SET captain_id = s.user_id,
        updated_at = now_at
    FROM (SELECT DISTINCT ON (p.invited_team_id) p.invited_team_id AS team_id, p.user_id
          FROM event_participants p
                   JOIN event_teams team ON team.id = p.invited_team_id
          WHERE team.captain_id = ANY (ids)
            AND p.invited
            AND p.status = 1
            AND NOT p.user_id = ANY (ids)
          ORDER BY p.invited_team_id, p.created_at, p.user_id) s
    WHERE t.id = s.team_id;

    DELETE FROM event_teams WHERE captain_id = ANY (ids);

    -- The delivery journal and inbox have no foreign key; pending
    -- participations, sessions, providers and the rest cascade.
    DELETE FROM notification_dispatches WHERE recipient_user_id = ANY (ids);
    DELETE FROM in_app_notifications WHERE user_id = ANY (ids);
    DELETE FROM users WHERE id = ANY (ids);
    GET DIAGNOSTICS purged = ROW_COUNT;
    RETURN purged;
END
$$;
