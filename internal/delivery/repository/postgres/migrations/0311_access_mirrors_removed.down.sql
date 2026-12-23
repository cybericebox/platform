DELETE FROM access_role_rights WHERE role_key = 'event_moderator' AND right_key = 'event.staff.view';
UPDATE access_roles SET description = 'Works in every section, does not handle the staff' WHERE key = 'event_moderator';

DROP FUNCTION access_user_role(uuid);
DROP FUNCTION access_user_roles(uuid);

-- The old columns take what the grants hold now, so the triggers start from the same state.
UPDATE users u
SET role = coalesce((SELECT g.role_key
                     FROM access_grants g
                     WHERE g.subject_type = 'user'
                       AND g.subject_id = u.id
                       AND g.role_key IN ('super_admin', 'admin', 'admin_viewer')
                     ORDER BY array_position(ARRAY ['super_admin', 'admin', 'admin_viewer'], g.role_key)
                     LIMIT 1), 'user');

DELETE FROM event_managers;
INSERT INTO event_managers (event_id, user_id, role, created_at)
SELECT DISTINCT ON (g.event_id, g.subject_id) g.event_id,
       g.subject_id,
       CASE g.role_key WHEN 'event_owner' THEN 0 WHEN 'event_moderator' THEN 1 ELSE 2 END AS role,
       g.granted_at
FROM event_access_grants g
WHERE g.subject_type = 'user'
  AND g.role_key IN ('event_owner', 'event_moderator', 'event_observer')
ORDER BY g.event_id, g.subject_id, role;

CREATE FUNCTION access_sync_user_role() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.role IS NOT DISTINCT FROM OLD.role THEN
        RETURN NULL;
    END IF;
    -- An ordinary new account has nothing to mirror.
    IF TG_OP = 'INSERT' AND NEW.role NOT IN ('super_admin', 'admin', 'admin_viewer') THEN
        RETURN NULL;
    END IF;

    WITH gone AS (
        DELETE FROM access_grants
            WHERE subject_type = 'user'
                AND subject_id = NEW.id
                AND role_key IN ('super_admin', 'admin', 'admin_viewer')
                AND role_key <> NEW.role
            RETURNING role_key)
    INSERT
    INTO access_grant_log (action, scope_type, subject_id, role_key, reason)
    SELECT 'revoke', 'platform', NEW.id, role_key, 'users.role'
    FROM gone;

    IF NEW.role IN ('super_admin', 'admin', 'admin_viewer') THEN
        INSERT INTO access_grants (subject_id, role_key, reason)
        VALUES (NEW.id, NEW.role, 'users.role')
        ON CONFLICT DO NOTHING;
        IF FOUND THEN
            INSERT INTO access_grant_log (action, scope_type, subject_id, role_key, reason)
            VALUES ('grant', 'platform', NEW.id, NEW.role, 'users.role');
        END IF;
    END IF;

    RETURN NULL;
END
$$;

CREATE TRIGGER users_access_sync
    AFTER INSERT OR UPDATE OF role
    ON users
    FOR EACH ROW
EXECUTE FUNCTION access_sync_user_role();

CREATE FUNCTION access_sync_event_manager() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    old_key   text;
    new_key   text;
    new_why   text := 'event_managers';
    removed   text;
    successor uuid;
BEGIN
    -- One transaction at a time per event: two role 0 inserts must not both see the owner grant free.
    PERFORM pg_advisory_xact_lock(hashtextextended(COALESCE(NEW.event_id, OLD.event_id)::text, 0));
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        old_key := CASE OLD.role WHEN 0 THEN 'event_owner' WHEN 1 THEN 'event_moderator' ELSE 'event_observer' END;
    END IF;
    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        new_key := CASE NEW.role WHEN 0 THEN 'event_owner' WHEN 1 THEN 'event_moderator' ELSE 'event_observer' END;
    END IF;
    IF TG_OP = 'UPDATE' AND OLD.event_id = NEW.event_id AND OLD.user_id = NEW.user_id AND old_key = new_key THEN
        RETURN NULL;
    END IF;

    IF old_key IS NOT NULL THEN
        DELETE
        FROM event_access_grants
        WHERE event_id = OLD.event_id
          AND subject_type = 'user'
          AND subject_id = OLD.user_id
          AND (role_key = old_key OR (old_key = 'event_owner' AND role_key = 'event_moderator'))
        RETURNING role_key INTO removed;
        -- A role 0 manager holds exactly one of the two: the owner grant, or the moderator grant of a second owner.
        IF removed IS NOT NULL THEN
            INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
            VALUES ('revoke', 'event', OLD.event_id, OLD.user_id, removed, 'event_managers');

            IF removed = 'event_owner' THEN
                -- The owner left: the earliest other role 0 manager, stored as a moderator, takes the owner grant.
                SELECT em.user_id
                INTO successor
                FROM event_managers em
                         JOIN event_access_grants g ON g.event_id = em.event_id
                    AND g.subject_type = 'user'
                    AND g.subject_id = em.user_id
                    AND g.role_key = 'event_moderator'
                WHERE em.event_id = OLD.event_id
                  AND em.role = 0
                  AND em.user_id <> OLD.user_id
                ORDER BY em.created_at, em.user_id
                LIMIT 1;
                IF successor IS NOT NULL THEN
                    UPDATE event_access_grants
                    SET role_key = 'event_owner',
                        reason   = 'event_managers: promoted when the owner left'
                    WHERE event_id = OLD.event_id
                      AND subject_type = 'user'
                      AND subject_id = successor
                      AND role_key = 'event_moderator';
                    IF FOUND THEN
                        INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
                        VALUES ('revoke', 'event', OLD.event_id, successor, 'event_moderator',
                                'event_managers: promoted when the owner left'),
                               ('grant', 'event', OLD.event_id, successor, 'event_owner',
                                'event_managers: promoted when the owner left');
                    END IF;
                END IF;
            END IF;
        END IF;
    END IF;

    IF new_key IS NOT NULL THEN
        IF new_key = 'event_owner' AND EXISTS (SELECT 1
                                               FROM event_access_grants
                                               WHERE event_id = NEW.event_id
                                                 AND role_key = 'event_owner'
                                                 AND subject_id <> NEW.user_id) THEN
            new_key := 'event_moderator';
            new_why := 'event_managers: second owner stored as moderator';
            RAISE NOTICE 'event % already has an owner; user % is stored as event_moderator', NEW.event_id, NEW.user_id;
        END IF;
        INSERT INTO event_access_grants (event_id, subject_id, role_key, reason)
        VALUES (NEW.event_id, NEW.user_id, new_key, new_why)
        -- Targeted: only a repeat of the same grant is skipped; a clash with the one-owner index raises.
        ON CONFLICT (event_id, subject_type, subject_id, role_key) DO NOTHING;
        IF FOUND THEN
            INSERT INTO access_grant_log (action, scope_type, event_id, subject_id, role_key, reason)
            VALUES ('grant', 'event', NEW.event_id, NEW.user_id, new_key, new_why);
        END IF;
    END IF;
    RETURN NULL;
END
$$;;

CREATE TRIGGER event_managers_access_sync
    AFTER INSERT OR UPDATE OR DELETE
    ON event_managers
    FOR EACH ROW
EXECUTE FUNCTION access_sync_event_manager();
