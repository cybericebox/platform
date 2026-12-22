-- Corrections of a broken question (owner, 2026-12-22): accept one more answer for a question, or withdraw it. Both are
-- appended to one log and never edited or deleted; an undo is one more row that points at what it undoes. What a
-- correction did to the results is kept as rows that point back at it (the verdicts it gave, the hints it refunded, the
-- points it froze), so undoing it takes exactly those away again.

CREATE TABLE event_question_corrections
(
    id                 uuid        PRIMARY KEY,
    event_id           uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    event_challenge_id uuid        NOT NULL REFERENCES event_challenges (id) ON DELETE CASCADE,
    -- 1 an answer is accepted too, 2 the question is withdrawn, 3 an undo of another correction
    kind               smallint    NOT NULL CHECK (kind IN (1, 2, 3)),
    -- kind 1: the value that is accepted too (compared like the expected one, under the options of the question)
    answer             text,
    -- kind 2: 1 the solvers keep their points, 2 nobody has points for it (the answer leaked)
    withdraw_mode      smallint,
    undoes_id          uuid        REFERENCES event_question_corrections (id),
    reason             text        NOT NULL CHECK (length(btrim(reason)) > 0),
    created_by         uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
    created_at         timestamptz NOT NULL,
    CONSTRAINT event_question_corrections_shape CHECK (
        (kind = 1 AND length(btrim(answer)) > 0 AND withdraw_mode IS NULL AND undoes_id IS NULL)
        OR (kind = 2 AND answer IS NULL AND withdraw_mode IN (1, 2) AND undoes_id IS NULL)
        OR (kind = 3 AND answer IS NULL AND withdraw_mode IS NULL AND undoes_id IS NOT NULL)
    )
);
CREATE INDEX event_question_corrections_challenge_idx ON event_question_corrections (event_challenge_id, created_at, id);
-- A correction is undone at most once.
CREATE UNIQUE INDEX event_question_corrections_undo_once ON event_question_corrections (undoes_id) WHERE undoes_id IS NOT NULL;

-- The verdicts a correction gave (or took back) on answers.
ALTER TABLE challenge_attempt_decisions
    ADD COLUMN correction_id uuid REFERENCES event_question_corrections (id);
CREATE INDEX challenge_attempt_decisions_correction_idx ON challenge_attempt_decisions (correction_id) WHERE correction_id IS NOT NULL;

-- Hints bought after the moment a team now counts as having solved the question: while the correction stands, their price
-- is not charged (balance mode; in the other mode the price follows the solve time by itself).
CREATE TABLE event_correction_hint_refunds
(
    correction_id     uuid NOT NULL REFERENCES event_question_corrections (id),
    team_challenge_id uuid NOT NULL,
    hint_id           uuid NOT NULL,
    PRIMARY KEY (correction_id, team_challenge_id, hint_id),
    FOREIGN KEY (team_challenge_id, hint_id) REFERENCES team_challenge_hint_unlocks (team_challenge_id, hint_id) ON DELETE CASCADE
);

-- The points a solver keeps for a withdrawn question, as they stood when it was withdrawn.
CREATE TABLE event_correction_frozen_points
(
    correction_id     uuid    NOT NULL REFERENCES event_question_corrections (id),
    team_challenge_id uuid    NOT NULL REFERENCES team_challenges (id) ON DELETE CASCADE,
    points            integer NOT NULL,
    PRIMARY KEY (correction_id, team_challenge_id)
);

-- Corrections that stand: not undone.
CREATE VIEW event_question_standing_corrections AS
SELECT c.*
FROM event_question_corrections c
WHERE c.kind IN (1, 2)
  AND NOT EXISTS (SELECT 1 FROM event_question_corrections undo WHERE undo.undoes_id = c.id);

-- The scoring formula of 0096 learns the two things above: a withdrawn question and refunded hints.
CREATE OR REPLACE FUNCTION event_solved_scores_at(p_event_id uuid, p_cutoff timestamptz, p_include_team uuid)
    RETURNS SETOF event_solved_score
    LANGUAGE sql
    STABLE
AS
$$
WITH charge AS (
    SELECT COALESCE((SELECT config.hint_charge_mode FROM event_configs config WHERE config.event_id = p_event_id), 0) AS mode
), solves AS (
    SELECT tc.event_id, tc.event_team_id, tc.id AS team_challenge_id,
           tc.event_challenge_id, solved.solved_at, solved.awarded_points,
           team.hidden,
           CASE WHEN e.static_points IS NOT NULL AND e.scoring_mode = 0
                     AND (e.force_event_scoring OR ec.scoring_mode IS NULL)
                THEN e.static_points ELSE ec.points END AS static_points,
           CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.scoring_mode ELSE ec.scoring_mode END AS scoring_mode,
           CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_min_points ELSE ec.dynamic_min_points END AS min_points,
           CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_max_points ELSE ec.dynamic_max_points END AS max_points,
           CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_floor_at_percent ELSE ec.dynamic_floor_at_percent END AS floor_percent,
           greatest(1, least(COALESCE(population.units_count, 1),
               (SELECT count(*) FROM event_teams population_team
                WHERE population_team.event_id = e.id AND NOT population_team.hidden))) AS population,
           count(*) FILTER (WHERE NOT team.hidden) OVER (PARTITION BY tc.event_challenge_id) AS visible_solve_count,
           count(*) FILTER (WHERE NOT team.hidden) OVER (
               PARTITION BY tc.event_challenge_id
               ORDER BY solved.solved_at, tc.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS visible_rank,
           CASE WHEN (SELECT mode FROM charge) = 0 THEN
               (SELECT COALESCE(sum(unlock.cost), 0)
                FROM team_challenge_hint_unlocks unlock
                WHERE unlock.team_challenge_id = tc.id
                  AND unlock.unlocked_at <= solved.solved_at
                  AND NOT EXISTS (SELECT 1 FROM event_correction_hint_refunds refund
                                  JOIN event_question_standing_corrections standing ON standing.id = refund.correction_id
                                  WHERE refund.team_challenge_id = unlock.team_challenge_id AND refund.hint_id = unlock.hint_id))
           ELSE 0 END AS hint_cost,
           frozen.points AS frozen_points
    FROM team_challenge_solves solved
    JOIN team_challenges tc ON tc.id = solved.team_challenge_id
    JOIN event_teams team ON team.id = tc.event_team_id
    JOIN event_challenges ec ON ec.id = tc.event_challenge_id
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
    JOIN events e ON e.id = tc.event_id
    LEFT JOIN event_scoring_populations population ON population.event_id = e.id
    -- A withdrawn question: its solvers keep the points they had when it was withdrawn (mode 1), or nobody has any (mode 2).
    LEFT JOIN event_question_standing_corrections withdrawal ON withdrawal.event_challenge_id = ec.id AND withdrawal.kind = 2
    LEFT JOIN event_correction_frozen_points frozen ON frozen.correction_id = withdrawal.id AND frozen.team_challenge_id = tc.id
    WHERE tc.event_id = p_event_id
      AND COALESCE(withdrawal.withdraw_mode, 0) <> 2
      AND (p_cutoff IS NULL OR solved.solved_at < p_cutoff OR tc.event_team_id = p_include_team)
), progress AS (
    SELECT solves.*,
           least(1::numeric, visible_solve_count::numeric /
                 greatest(1::numeric, population::numeric * floor_percent::numeric / 100)) AS popularity_progress,
           ceil(population::numeric * floor_percent::numeric / 100) AS ladder_floor_units
    FROM solves
), ranked AS (
    SELECT progress.*,
           least(1::numeric, greatest(0::numeric,
                 (visible_rank - 1)::numeric / greatest(1::numeric, ladder_floor_units - 1))) AS ladder_progress
    FROM progress
)
SELECT event_id, event_team_id, team_challenge_id, event_challenge_id, solved_at,
       COALESCE(frozen_points, greatest(0, (CASE WHEN hidden THEN static_points
            WHEN scoring_mode = 1 THEN round(max_points - (max_points - min_points) *
                 power(popularity_progress, 2) * (3 - 2 * popularity_progress))::integer
            WHEN scoring_mode = 2 THEN
                CASE WHEN ladder_floor_units <= 1 THEN min_points
                     ELSE round(max_points - (max_points - min_points) *
                          power(ladder_progress, 2) * (3 - 2 * ladder_progress))::integer END
            ELSE COALESCE(awarded_points, static_points) END) - hint_cost))::integer AS points,
       true AS solve
FROM ranked
UNION ALL
SELECT unlock.event_id, unlock.event_team_id, unlock.team_challenge_id, unlock.event_challenge_id,
       unlock.unlocked_at, (-unlock.cost)::integer, false
FROM team_challenge_hint_unlocks unlock
JOIN event_challenges ec ON ec.id = unlock.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
WHERE unlock.event_id = p_event_id
  AND (SELECT mode FROM charge) = 1
  AND unlock.cost > 0
  AND NOT EXISTS (SELECT 1 FROM event_question_standing_corrections withdrawal
                  WHERE withdrawal.event_challenge_id = unlock.event_challenge_id AND withdrawal.kind = 2 AND withdrawal.withdraw_mode = 2)
  AND NOT EXISTS (SELECT 1 FROM event_correction_hint_refunds refund
                  JOIN event_question_standing_corrections standing ON standing.id = refund.correction_id
                  WHERE refund.team_challenge_id = unlock.team_challenge_id AND refund.hint_id = unlock.hint_id)
  AND (p_cutoff IS NULL OR unlock.unlocked_at < p_cutoff OR unlock.event_team_id = p_include_team)
$$;

-- A big task is finished without the questions that were withdrawn: nothing closes again for a team by a withdrawal.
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

-- A withdrawn question no longer holds back what waits for it: for the questions and labs that come after it, it counts as
-- passed (the other conditions of opening stay as they are).
CREATE FUNCTION event_question_withdrawn(p_challenge uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1 FROM event_question_standing_corrections withdrawal WHERE withdrawal.event_challenge_id = p_challenge AND withdrawal.kind = 2)
$$;
