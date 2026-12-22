-- A participant's own mark "read" on a theory task.
CREATE TABLE event_theory_reads
(
    event_id           uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id            uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    event_challenge_id uuid        NOT NULL REFERENCES event_challenges (id) ON DELETE CASCADE,
    read_at            timestamptz NOT NULL,
    PRIMARY KEY (user_id, event_challenge_id)
);
CREATE INDEX event_theory_reads_challenge_idx ON event_theory_reads (event_challenge_id);
CREATE INDEX event_theory_reads_event_idx ON event_theory_reads (event_id, user_id);

-- Theory blocks nothing: a big task waits for the practice tasks of another one only.
CREATE OR REPLACE FUNCTION event_exercise_finished(p_team uuid, p_exercise uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
WITH live AS (SELECT ec.id
              FROM event_challenges ec
              WHERE ec.event_exercise_id = p_exercise
                AND ec.published
                -- a theory task is only read: it holds nothing back
                AND ec.task_type <> 6
                AND NOT EXISTS (SELECT 1 FROM event_question_standing_corrections w WHERE w.event_challenge_id = ec.id AND w.kind = 2))
SELECT
       -- a big task the team cannot see (taken off the event, or of a part the team is not in) is nothing to wait for: no team could finish it
       NOT EXISTS (SELECT 1 FROM event_exercises ee WHERE ee.id = p_exercise AND ee.status <> 2 AND event_stage_includes(ee.stage_id, p_team))
       OR NOT EXISTS (SELECT 1 FROM live)
       OR (EXISTS (SELECT 1
                   FROM live
                            JOIN team_challenges tc ON tc.event_challenge_id = live.id AND tc.event_team_id = p_team AND tc.readiness = 2)
           AND NOT EXISTS (SELECT 1
                           FROM live
                                    JOIN team_challenges tc ON tc.event_challenge_id = live.id AND tc.event_team_id = p_team AND tc.readiness = 2
                                    LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
                           WHERE solved.team_challenge_id IS NULL))
$$;
