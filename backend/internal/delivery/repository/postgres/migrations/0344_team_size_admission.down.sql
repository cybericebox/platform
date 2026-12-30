CREATE OR REPLACE FUNCTION event_team_admitted(p_event_id uuid, p_individual boolean, p_admitted_manually boolean,
                                               p_admission_locked boolean, p_member_count integer)
    RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT p_individual OR p_admitted_manually OR p_admission_locked
           OR p_member_count >= COALESCE(event_min_team_size(p_event_id), 1)
$$;
