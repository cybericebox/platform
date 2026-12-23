-- The head of an event (the role event_owner): at most one by event_access_grants_one_owner_idx, changed only by the
-- transfer. An account that is not there yet gets an invitation; the current head stays until it signs in.

-- The new head and the former one are told: the bell and the letter are on by default.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
SELECT s.signal_type, c.channel, true, '{"kind":"signal_subject"}'::jsonb
FROM (VALUES ('event.head.assigned'), ('event.head.removed')) AS s(signal_type)
CROSS JOIN (VALUES ('email'), ('in_app')) AS c(channel)
ON CONFLICT (signal_type, channel) DO NOTHING;

-- What the transfer does when the invited address signs in.
ALTER TABLE event_staff_invitations
    ADD COLUMN keep_previous boolean NOT NULL DEFAULT false,
    ADD COLUMN reason        text    NOT NULL DEFAULT '' CHECK (char_length(reason) <= 500);

-- One invitation of a head waits per event: there is one head to become.
CREATE UNIQUE INDEX event_staff_invitations_one_head_idx ON event_staff_invitations (event_id)
    WHERE closed_at IS NULL AND role_key = 'event_owner';

-- The head of an event that is not archived cannot be a deleted account. Both sides lock the person first, so a deletion
-- and an appointment made at the same moment do not pass each other.
CREATE FUNCTION access_keep_event_head() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('event-head:' || NEW.id::text, 0));
    IF EXISTS (SELECT 1
               FROM event_access_grants g
                        JOIN events e ON e.id = g.event_id
               WHERE g.role_key = 'event_owner'
                 AND g.subject_id = NEW.id
                 AND (e.archive_at IS NULL OR e.archive_at > now())) THEN
        RAISE EXCEPTION 'the account is the head of an event that is not archived'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'users_head_of_event_check';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER users_keep_event_head
    BEFORE UPDATE OF deleted_at
    ON users
    FOR EACH ROW
    WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION access_keep_event_head();

CREATE FUNCTION access_refuse_deleted_head() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('event-head:' || NEW.subject_id::text, 0));
    IF EXISTS (SELECT 1 FROM users WHERE id = NEW.subject_id AND deleted_at IS NOT NULL) THEN
        RAISE EXCEPTION 'a deleted account cannot be the head of an event'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'event_access_grants_head_alive_check';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER event_access_grants_head_alive
    BEFORE INSERT OR UPDATE OF role_key, subject_id
    ON event_access_grants
    FOR EACH ROW
    WHEN (NEW.role_key = 'event_owner')
EXECUTE FUNCTION access_refuse_deleted_head();
