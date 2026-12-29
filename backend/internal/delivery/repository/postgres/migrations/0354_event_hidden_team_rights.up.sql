-- Who plays for the hidden team of the organisers: a person whose roles held at the event give both the preview right
-- and the right to solve as that team. Roles of the platform do not make anybody a member.
CREATE FUNCTION hidden_team_member(p_event uuid, p_user uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1 FROM access_granted h
               WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.preview'))
   AND EXISTS (SELECT 1 FROM access_granted h
               WHERE h.event_id = p_event AND h.user_id = p_user AND access_role_has(h.role_key, 'event.labs.modteam'))
$$;

-- What has to follow a change of the members of that team outside the database, written with the change: the clients of
-- the team are derived again, and whoever is not a member any more loses the client and the stored config.
CREATE FUNCTION hidden_team_access_changed(p_event uuid) RETURNS void
    LANGUAGE plpgsql AS
$$
DECLARE
    team uuid;
BEGIN
    SELECT t.id INTO team
    FROM event_teams t
             JOIN events e ON e.id = t.event_id AND e.infrastructure_allowed
    WHERE t.event_id = p_event AND t.moderators;
    IF team IS NULL THEN
        RETURN;
    END IF;
    WITH gone AS (
        DELETE FROM user_vpn_configs c
            WHERE c.scope = 'event' AND c.scope_ref = p_event
                AND NOT hidden_team_member(p_event, c.user_id)
                AND NOT EXISTS (SELECT 1 FROM event_participants p
                                WHERE p.event_id = p_event AND p.user_id = c.user_id AND p.status = 2)
            RETURNING c.user_id)
    INSERT INTO event_lab_client_drops (event_id, user_id)
    SELECT p_event, gone.user_id FROM gone;
    INSERT INTO event_lab_access_syncs (event_team_id, desired_revision, applied_revision, updated_at)
    VALUES (team, 1, 0, now())
    ON CONFLICT (event_team_id) DO UPDATE
        SET desired_revision = event_lab_access_syncs.desired_revision + 1,
            operation_id = NULL, policy_fingerprint = '', expected_group_uid = '',
            updated_at = EXCLUDED.updated_at;
END
$$;

-- Deferred to the commit: a change of role takes one grant away and gives another, and only the end state counts.
CREATE FUNCTION hidden_team_grant_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM hidden_team_access_changed(COALESCE(NEW.event_id, OLD.event_id));
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER event_access_grants_hidden_team
    AFTER INSERT OR UPDATE OR DELETE
    ON event_access_grants
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION hidden_team_grant_changed();

CREATE FUNCTION hidden_team_role_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    changed text;
    right_changed boolean;
BEGIN
    changed := COALESCE(NEW.role_key, OLD.role_key);
    right_changed := COALESCE(NEW.right_key IN ('event.preview', 'event.labs.modteam'), false)
        OR COALESCE(OLD.right_key IN ('event.preview', 'event.labs.modteam'), false);
    IF right_changed THEN
        PERFORM hidden_team_access_changed(g.event_id)
        FROM (SELECT DISTINCT event_id FROM event_access_grants WHERE role_key = changed) g;
    END IF;
    RETURN NULL;
END
$$;

CREATE CONSTRAINT TRIGGER access_role_rights_hidden_team
    AFTER INSERT OR UPDATE OR DELETE
    ON access_role_rights
    DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW
EXECUTE FUNCTION hidden_team_role_changed();
