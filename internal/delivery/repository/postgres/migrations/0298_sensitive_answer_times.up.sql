-- A permanent event has no end to count the retention of sensitive answers from: it runs from the moment the person or
-- the team was accepted, or from the answer when that came later. The moments nothing kept yet are kept here.

-- A change of an answer by staff leaves submitted_at alone (the moment the participant answered), so it has its own mark.
ALTER TABLE event_form_answers
    ADD COLUMN sensitive_changed_at timestamptz;

-- admitted_at: the first moment the team was admitted to the event (a team that waits has none). The second mark is the
-- last time the value of a sensitive team field was written.
ALTER TABLE event_teams
    ADD COLUMN admitted_at          timestamptz,
    ADD COLUMN sensitive_changed_at timestamptz;

UPDATE event_teams
SET admitted_at = created_at
WHERE individual
   OR admitted_manually
   OR admission_locked
   OR member_count >= event_min_team_size(event_id);

UPDATE event_teams
SET sensitive_changed_at = updated_at
WHERE extra_fields <> '{}'::jsonb;

-- Only a written value counts: the retention job removing keys leaves the mark alone.
CREATE FUNCTION event_answer_keys_written(p_old jsonb, p_new jsonb, p_keys text[]) RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM unnest(p_keys) AS k
               WHERE p_new ? k
                 AND (p_new -> k) IS DISTINCT FROM (p_old -> k))
$$;

CREATE FUNCTION event_form_answers_mark_sensitive() RETURNS trigger
    LANGUAGE plpgsql
AS
$$
BEGIN
    IF event_answer_keys_written(OLD.answers, NEW.answers,
                                 event_form_sensitive_keys((SELECT v.form_id FROM event_form_versions v WHERE v.id = NEW.form_version_id))) THEN
        NEW.sensitive_changed_at := now();
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER event_form_answers_mark_sensitive
    BEFORE UPDATE OF answers
    ON event_form_answers
    FOR EACH ROW
EXECUTE FUNCTION event_form_answers_mark_sensitive();

CREATE FUNCTION event_teams_mark_retention() RETURNS trigger
    LANGUAGE plpgsql
AS
$$
BEGIN
    IF NEW.admitted_at IS NULL AND (NEW.individual OR NEW.admitted_manually OR NEW.admission_locked
        OR NEW.member_count >= event_min_team_size(NEW.event_id)) THEN
        NEW.admitted_at := now();
    END IF;
    IF event_answer_keys_written(CASE WHEN TG_OP = 'UPDATE' THEN OLD.extra_fields ELSE '{}'::jsonb END, NEW.extra_fields,
                                 (SELECT COALESCE(event_sensitive_keys(c.document), ARRAY[]::text[])
                                  FROM event_team_field_configs c
                                  WHERE c.event_id = NEW.event_id)) THEN
        NEW.sensitive_changed_at := now();
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER event_teams_mark_retention
    BEFORE INSERT OR UPDATE
    ON event_teams
    FOR EACH ROW
EXECUTE FUNCTION event_teams_mark_retention();
