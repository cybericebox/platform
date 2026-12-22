-- Back to the function of 0275.

CREATE OR REPLACE FUNCTION event_exercise_finished(p_team uuid, p_exercise uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
WITH live AS (SELECT ec.id
              FROM event_challenges ec
              WHERE ec.event_exercise_id = p_exercise
                AND ec.published
                AND NOT EXISTS (SELECT 1 FROM event_question_standing_corrections w WHERE w.event_challenge_id = ec.id AND w.kind = 2))
SELECT NOT EXISTS (SELECT 1 FROM live)
       OR (EXISTS (SELECT 1
                   FROM live
                            JOIN team_challenges tc ON tc.event_challenge_id = live.id AND tc.event_team_id = p_team AND tc.readiness = 2)
           AND NOT EXISTS (SELECT 1
                           FROM live
                                    JOIN team_challenges tc ON tc.event_challenge_id = live.id AND tc.event_team_id = p_team AND tc.readiness = 2
                                    LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
                           WHERE solved.team_challenge_id IS NULL))
$$;
