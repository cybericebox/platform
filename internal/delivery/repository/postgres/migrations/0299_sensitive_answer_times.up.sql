-- A permanent event has no end to count the retention of sensitive answers from: it runs from the moment the person or
-- the team was accepted, or from the answer when that came later. The moments nothing kept yet are kept here.

-- A change of an answer by staff leaves submitted_at alone (the moment the participant answered), so it has its own mark.
-- erased_keys: the questions whose answer the retention job removed. They are not counted as unfilled (nobody is asked again)
-- and the organizer sees them as deleted; a new answer takes its key off the list.
ALTER TABLE event_form_answers
    ADD COLUMN sensitive_changed_at timestamptz,
    ADD COLUMN erased_keys          text[] NOT NULL DEFAULT '{}';

-- admitted_at: the first moment the team was admitted to the event (a team that waits has none). The second mark is the
-- last time the value of a sensitive team field was written.
ALTER TABLE event_teams
    ADD COLUMN admitted_at          timestamptz,
    ADD COLUMN sensitive_changed_at timestamptz,
    ADD COLUMN erased_keys          text[] NOT NULL DEFAULT '{}';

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
    NEW.erased_keys := ARRAY(SELECT k FROM unnest(NEW.erased_keys) AS k WHERE NOT NEW.extra_fields ? k);
    RETURN NEW;
END
$$;

CREATE TRIGGER event_teams_mark_retention
    BEFORE INSERT OR UPDATE
    ON event_teams
    FOR EACH ROW
EXECUTE FUNCTION event_teams_mark_retention();

-- A new answer takes its keys off the lists of every version of the same form the person answered.
CREATE FUNCTION event_form_answers_forget_erased() RETURNS trigger
    LANGUAGE plpgsql
AS
$$
BEGIN
    UPDATE event_form_answers a
    SET erased_keys = ARRAY(SELECT k FROM unnest(a.erased_keys) AS k WHERE NOT NEW.answers ? k)
    FROM event_form_versions mine,
         event_form_versions theirs
    WHERE mine.id = NEW.form_version_id
      AND theirs.id = a.form_version_id
      AND theirs.form_id = mine.form_id
      AND a.event_id = NEW.event_id
      AND a.user_id = NEW.user_id
      AND a.team_id = NEW.team_id
      AND a.erased_keys && ARRAY(SELECT jsonb_object_keys(NEW.answers));
    RETURN NULL;
END
$$;

CREATE TRIGGER event_form_answers_forget_erased
    AFTER INSERT OR UPDATE OF answers
    ON event_form_answers
    FOR EACH ROW
EXECUTE FUNCTION event_form_answers_forget_erased();

-- The erased questions of the registration form of one person: of every version they answered, less what they have
-- answered since.
CREATE FUNCTION event_registration_erased_keys(p_event_id uuid, p_user_id uuid)
    RETURNS text[]
    LANGUAGE sql
    STABLE
AS
$$
SELECT COALESCE(array_agg(DISTINCT k ORDER BY k), '{}')::text[]
FROM event_form_answers a
         JOIN event_form_versions v ON v.id = a.form_version_id
         JOIN event_forms f ON f.id = v.form_id
         CROSS JOIN LATERAL unnest(a.erased_keys) AS k
WHERE a.event_id = p_event_id
  AND a.user_id = p_user_id
  AND f.purpose = 'registration'
  AND NOT COALESCE(event_registration_answers(p_event_id, p_user_id) ? k, false)
$$;
