-- A team is ready by its present size: a team larger than the maximum is not admitted, the same as a team smaller than
-- the minimum. The limits may change after publication (until the start), so nothing is stored about it. A manual
-- admission and the lock of a team that already competed still hold.
CREATE OR REPLACE FUNCTION event_team_admitted(p_event_id uuid, p_individual boolean, p_admitted_manually boolean,
                                               p_admission_locked boolean, p_member_count integer)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT p_individual OR p_admitted_manually OR p_admission_locked
           OR (p_member_count >= COALESCE(event_min_team_size(p_event_id), 1)
               AND NOT EXISTS (SELECT 1
                               FROM event_configs config
                               WHERE config.event_id = p_event_id
                                 AND config.participation = 1
                                 AND config.max_team_size > 0
                                 AND config.max_team_size < p_member_count))
$$;
