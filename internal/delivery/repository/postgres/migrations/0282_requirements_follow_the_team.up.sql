-- The state of a requirement of a team belongs to the team it was given for, and so does the answer. A person who changes team
-- takes nothing of the old team's state to the new one, not even the one who wrote the answer.
--
-- team_id of a delivery: the team the state (an answer, a decision, a waiver) was settled for; null while nothing is settled.
ALTER TABLE event_form_deliveries
    ADD COLUMN team_id uuid;

-- team_id of an answer: the team an answer to a requirement of a team was written for; the nil uuid for the answer of a person.
-- Answers are kept per (version, person, team): the text the organiser accepted for a team stays with that team when its
-- author answers again for another one.
ALTER TABLE event_form_answers
    ADD COLUMN team_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE event_form_answers
    DROP CONSTRAINT event_form_answers_pkey,
    ADD CONSTRAINT event_form_answers_pkey PRIMARY KEY (form_version_id, user_id, team_id);

-- What is settled already belongs to the team the person is in now.
UPDATE event_form_deliveries d
SET team_id = p.team_id
FROM event_form_assignments a,
     event_form_versions v,
     event_participants p
WHERE a.id = d.assignment_id
  AND a.subject = 'team'
  AND v.id = d.form_version_id
  AND p.event_id = v.event_id
  AND p.user_id = d.user_id
  AND p.team_id IS NOT NULL
  AND d.state <> 'pending';
UPDATE event_form_answers a
SET team_id = d.team_id
FROM event_form_deliveries d
WHERE d.form_version_id = a.form_version_id
  AND d.user_id = a.user_id
  AND d.team_id IS NOT NULL
  AND d.answered_by = d.user_id;

CREATE FUNCTION event_requirements_follow_team() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
BEGIN
    -- Whatever the way a person comes to another team or leaves one, what they had of a requirement of a team goes (the
    -- author of the answer too): the state belongs to the team it was given for.
    UPDATE event_form_deliveries d
    SET state         = 'pending',
        submitted_at  = NULL,
        completed_at  = NULL,
        reviewed_by   = NULL,
        reviewed_at   = NULL,
        return_reason = NULL,
        waived_by     = NULL,
        waived_at     = NULL,
        waive_reason  = NULL,
        answered_by   = NULL,
        team_id       = NULL
    FROM event_form_assignments a,
         event_form_versions v
    WHERE d.user_id = NEW.user_id
      AND a.id = d.assignment_id
      AND a.subject = 'team'
      AND v.id = d.form_version_id
      AND v.event_id = NEW.event_id
      AND (d.state <> 'pending' OR d.team_id IS NOT NULL);

    IF NEW.team_id IS NOT NULL THEN
        -- Joining: the deliveries of the team are locked first, in the order of user_id (the order an answer takes them in),
        -- so a join and an answer take turns. Then the person has the deliveries of the team's requirements, in the state
        -- the team itself settled (a state settled for another team is never a source), pending included.
        PERFORM 1
        FROM event_form_deliveries d
                 JOIN event_form_assignments a ON a.id = d.assignment_id AND a.subject = 'team'
                 JOIN event_form_versions v ON v.id = d.form_version_id AND v.event_id = NEW.event_id
                 JOIN event_participants mp ON mp.event_id = v.event_id AND mp.user_id = d.user_id AND mp.team_id = NEW.team_id
        WHERE d.user_id <> NEW.user_id
        ORDER BY d.user_id
            FOR UPDATE OF d;

        INSERT INTO event_form_deliveries (form_version_id, user_id, assignment_id, presentation, dismissible, gates, created_at,
                                           state, submitted_at, completed_at, reviewed_by, reviewed_at, return_reason,
                                           waived_by, waived_at, waive_reason, answered_by, team_id)
        SELECT DISTINCT ON (s.form_version_id, s.assignment_id) s.form_version_id,
                                                                NEW.user_id,
                                                                s.assignment_id,
                                                                s.presentation,
                                                                s.dismissible,
                                                                s.gates,
                                                                now(),
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.state ELSE 'pending' END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.submitted_at END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.completed_at END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.reviewed_by END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.reviewed_at END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.return_reason END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.waived_by END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.waived_at END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN s.waive_reason END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN COALESCE(s.answered_by, s.user_id) END,
                                                                CASE WHEN s.team_id = NEW.team_id AND s.state <> 'pending' THEN NEW.team_id END
        FROM event_form_deliveries s
                 JOIN event_form_assignments a ON a.id = s.assignment_id AND a.subject = 'team' AND a.deleted_at IS NULL
                 JOIN event_form_versions v ON v.id = s.form_version_id AND v.event_id = NEW.event_id
                 JOIN event_participants mp ON mp.event_id = v.event_id AND mp.user_id = s.user_id AND mp.team_id = NEW.team_id
        WHERE s.user_id <> NEW.user_id
        ORDER BY s.form_version_id, s.assignment_id, (s.team_id = NEW.team_id AND s.state <> 'pending') DESC, s.submitted_at DESC NULLS LAST, s.user_id
        ON CONFLICT (form_version_id, user_id) DO UPDATE
            SET state         = EXCLUDED.state,
                submitted_at  = EXCLUDED.submitted_at,
                completed_at  = EXCLUDED.completed_at,
                reviewed_by   = EXCLUDED.reviewed_by,
                reviewed_at   = EXCLUDED.reviewed_at,
                return_reason = EXCLUDED.return_reason,
                waived_by     = EXCLUDED.waived_by,
                waived_at     = EXCLUDED.waived_at,
                waive_reason  = EXCLUDED.waive_reason,
                answered_by   = EXCLUDED.answered_by,
                team_id       = EXCLUDED.team_id;
    END IF;
    RETURN NEW;
END
$fn$;

CREATE TRIGGER event_requirements_follow_team_insert
    AFTER INSERT
    ON event_participants
    FOR EACH ROW
    WHEN (NEW.team_id IS NOT NULL)
EXECUTE FUNCTION event_requirements_follow_team();

CREATE TRIGGER event_requirements_follow_team_update
    AFTER UPDATE OF team_id
    ON event_participants
    FOR EACH ROW
    WHEN (OLD.team_id IS DISTINCT FROM NEW.team_id)
EXECUTE FUNCTION event_requirements_follow_team();
