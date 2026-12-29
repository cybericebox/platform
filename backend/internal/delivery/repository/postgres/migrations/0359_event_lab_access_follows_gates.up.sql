-- What a person still has to confirm or fill closes the labs as well: a change of it asks for the laboratory access of
-- the teams to be brought up again.
CREATE FUNCTION request_event_lab_access(target uuid, only_team uuid DEFAULT NULL) RETURNS void
    LANGUAGE sql AS
$$
INSERT INTO event_lab_access_syncs (event_team_id, desired_revision, applied_revision, updated_at)
SELECT team.id, 1, 0, now()
FROM event_teams team
         JOIN events event ON event.id = team.event_id AND event.infrastructure_allowed
WHERE team.event_id = target
  AND NOT team.moderators
  AND (only_team IS NULL OR team.id = only_team)
ORDER BY team.id
ON CONFLICT (event_team_id) DO UPDATE
    SET desired_revision = event_lab_access_syncs.desired_revision + 1,
        operation_id = NULL, policy_fingerprint = '', expected_group_uid = '',
        updated_at = EXCLUDED.updated_at
$$;

-- The team of one participant.
CREATE FUNCTION request_event_lab_access_of(target uuid, person uuid) RETURNS void
    LANGUAGE sql AS
$$
SELECT request_event_lab_access(target, participant.team_id)
FROM event_participants participant
WHERE participant.event_id = target AND participant.user_id = person AND participant.team_id IS NOT NULL
$$;

-- A page starts or stops asking for agreement, a form rule or the team questions change: the whole event.
CREATE FUNCTION event_gate_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF TG_OP = 'DELETE' THEN
        PERFORM request_event_lab_access(OLD.event_id);
    ELSE
        PERFORM request_event_lab_access(NEW.event_id);
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER event_page_gates_lab_access AFTER INSERT OR UPDATE OR DELETE ON event_page_gates
    FOR EACH ROW EXECUTE FUNCTION event_gate_changed();
CREATE TRIGGER event_form_assignments_lab_access AFTER UPDATE OR DELETE ON event_form_assignments
    FOR EACH ROW EXECUTE FUNCTION event_gate_changed();
CREATE TRIGGER event_forms_lab_access AFTER UPDATE ON event_forms
    FOR EACH ROW EXECUTE FUNCTION event_gate_changed();
CREATE TRIGGER event_form_versions_lab_access AFTER INSERT OR UPDATE ON event_form_versions
    FOR EACH ROW EXECUTE FUNCTION event_gate_changed();
CREATE TRIGGER event_team_field_configs_lab_access AFTER INSERT OR UPDATE ON event_team_field_configs
    FOR EACH ROW EXECUTE FUNCTION event_gate_changed();
CREATE TRIGGER event_pages_lab_access AFTER UPDATE OF published_at ON event_pages
    FOR EACH ROW WHEN (OLD.published_at IS DISTINCT FROM NEW.published_at) EXECUTE FUNCTION event_gate_changed();

-- One person confirms, is waived, gets or answers a form.
CREATE FUNCTION event_page_confirmation_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM request_event_lab_access_of(NEW.event_id, NEW.user_id);
    RETURN NULL;
END
$$;

CREATE TRIGGER event_page_confirmations_lab_access AFTER INSERT OR UPDATE ON event_page_confirmations
    FOR EACH ROW EXECUTE FUNCTION event_page_confirmation_changed();

CREATE FUNCTION event_form_delivery_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    delivery event_form_deliveries := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    PERFORM request_event_lab_access_of(version.event_id, delivery.user_id)
    FROM event_form_versions version
    WHERE version.id = delivery.form_version_id;
    RETURN NULL;
END
$$;

CREATE TRIGGER event_form_deliveries_lab_access AFTER INSERT OR UPDATE OR DELETE ON event_form_deliveries
    FOR EACH ROW EXECUTE FUNCTION event_form_delivery_changed();

-- The count of unfilled required fields of a person or a team.
CREATE FUNCTION event_participant_fields_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM request_event_lab_access(NEW.event_id, NEW.team_id) WHERE NEW.team_id IS NOT NULL;
    RETURN NULL;
END
$$;

CREATE TRIGGER event_participants_fields_lab_access AFTER UPDATE OF fields_missing ON event_participants
    FOR EACH ROW WHEN (OLD.fields_missing IS DISTINCT FROM NEW.fields_missing)
    EXECUTE FUNCTION event_participant_fields_changed();

CREATE FUNCTION event_team_fields_changed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM request_event_lab_access(NEW.event_id, NEW.id);
    RETURN NULL;
END
$$;

CREATE TRIGGER event_teams_fields_lab_access AFTER UPDATE OF fields_missing ON event_teams
    FOR EACH ROW WHEN (OLD.fields_missing IS DISTINCT FROM NEW.fields_missing) EXECUTE FUNCTION event_team_fields_changed();
