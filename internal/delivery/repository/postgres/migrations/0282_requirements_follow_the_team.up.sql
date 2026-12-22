-- A requirement of a team is the team's: whoever comes into the team takes its state, whoever leaves keeps nothing of it
-- that would let them through alone. One trigger on the team of a participant, so every way of changing a team (a join, an
-- invitation, a move, a replacement, a merge) follows the same rule and runs in the transaction of the change.
CREATE FUNCTION event_requirements_follow_team() RETURNS trigger
    LANGUAGE plpgsql AS
$fn$
BEGIN
    IF TG_OP = 'UPDATE' AND OLD.team_id IS NOT NULL THEN
        -- Leaving: what came from the team goes, what the person answered themselves stays.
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
            answered_by   = NULL
        FROM event_form_assignments a,
             event_form_versions v
        WHERE d.user_id = NEW.user_id
          AND a.id = d.assignment_id
          AND a.subject = 'team'
          AND v.id = d.form_version_id
          AND v.event_id = NEW.event_id
          AND d.state <> 'pending'
          AND d.answered_by IS DISTINCT FROM NEW.user_id;
    END IF;

    IF NEW.team_id IS NOT NULL THEN
        -- Joining: take the deliveries of the team's requirements in the state the team has. The deliveries of the team are
        -- locked first, in the order of user_id (the order an answer takes them in), so a join and an answer take turns.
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
                                           waived_by, waived_at, waive_reason, answered_by)
        SELECT DISTINCT ON (s.form_version_id, s.assignment_id) s.form_version_id,
                                                                NEW.user_id,
                                                                s.assignment_id,
                                                                s.presentation,
                                                                s.dismissible,
                                                                s.gates,
                                                                now(),
                                                                s.state,
                                                                s.submitted_at,
                                                                s.completed_at,
                                                                s.reviewed_by,
                                                                s.reviewed_at,
                                                                s.return_reason,
                                                                s.waived_by,
                                                                s.waived_at,
                                                                s.waive_reason,
                                                                COALESCE(s.answered_by, s.user_id)
        FROM event_form_deliveries s
                 JOIN event_form_assignments a ON a.id = s.assignment_id AND a.subject = 'team' AND a.deleted_at IS NULL
                 JOIN event_form_versions v ON v.id = s.form_version_id AND v.event_id = NEW.event_id
                 JOIN event_participants mp ON mp.event_id = v.event_id AND mp.user_id = s.user_id AND mp.team_id = NEW.team_id
        WHERE s.user_id <> NEW.user_id
        ORDER BY s.form_version_id, s.assignment_id, (s.state <> 'pending') DESC, s.submitted_at DESC NULLS LAST, s.user_id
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
                answered_by   = EXCLUDED.answered_by
        WHERE EXCLUDED.state <> 'pending';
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
