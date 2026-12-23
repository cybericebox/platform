-- The grant tables are the record of who holds which role. The staff of an event is read and written there, so the
-- trigger that copied event_managers goes; the table stays, unread, until it is dropped.
DROP TRIGGER event_managers_access_sync ON event_managers;
DROP FUNCTION access_sync_event_manager();

-- users.role stays until it is dropped, as a copy of the grants for the readers that show one role: the grant tables
-- write it. A new account still comes with its role in the column, so that trigger stays for statements of the
-- application and is silent for the copy.
DROP TRIGGER users_access_sync ON users;
CREATE TRIGGER users_access_sync
    AFTER INSERT OR UPDATE OF role
    ON users
    FOR EACH ROW
    WHEN (pg_trigger_depth() = 0)
EXECUTE FUNCTION access_sync_user_role();

CREATE FUNCTION access_copy_user_role() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    person uuid := CASE WHEN TG_OP = 'DELETE' THEN OLD.subject_id ELSE NEW.subject_id END;
    held   text;
BEGIN
    IF (CASE WHEN TG_OP = 'DELETE' THEN OLD.subject_type ELSE NEW.subject_type END) <> 'user' THEN
        RETURN NULL;
    END IF;
    SELECT g.role_key
    INTO held
    FROM access_grants g
    WHERE g.subject_type = 'user'
      AND g.subject_id = person
      AND g.role_key IN ('super_admin', 'admin', 'admin_viewer')
      AND (g.expires_at IS NULL OR g.expires_at > now())
    ORDER BY array_position(ARRAY ['super_admin', 'admin', 'admin_viewer'], g.role_key)
    LIMIT 1;
    UPDATE users SET role = coalesce(held, 'user') WHERE id = person AND role <> coalesce(held, 'user');
    RETURN NULL;
END
$$;

CREATE TRIGGER access_grants_copy_user_role
    AFTER INSERT OR UPDATE OR DELETE
    ON access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_copy_user_role();

-- The roles a person holds on everything, their own and through groups; {user} when none. The list of people shows,
-- filters and counts them.
CREATE FUNCTION access_user_roles(p_user uuid) RETURNS text[]
    LANGUAGE sql
    STABLE
AS
$$
SELECT coalesce(array_agg(DISTINCT g.role_key), '{user}')
FROM access_granted g
WHERE g.user_id = p_user
  AND g.event_id IS NULL
$$;

-- The one role shown where there is room for one: full access, the administrator, the observer, then any other.
CREATE FUNCTION access_user_role(p_user uuid) RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT r.role_key
FROM unnest(access_user_roles(p_user)) AS r(role_key)
ORDER BY array_position(ARRAY ['super_admin', 'admin', 'admin_viewer'], r.role_key), r.role_key
LIMIT 1
$$;
