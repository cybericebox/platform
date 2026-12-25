-- The row type changes, so the view, the function and the type are made again (the view through EXECUTE, as before).
DO
$$
    BEGIN
        EXECUTE 'DROP VIEW event_solved_scores';
    END
$$;
DROP FUNCTION event_solved_scores_at(uuid, timestamptz, uuid);
DROP TYPE event_solved_score;

CREATE TYPE event_solved_score AS
(
    event_id           uuid,
    event_team_id      uuid,
    team_challenge_id  uuid,
    event_challenge_id uuid,
    solved_at          timestamptz,
    points             integer,
    solve              boolean
);

CREATE FUNCTION event_solved_scores_at(p_event_id uuid, p_cutoff timestamptz, p_include_team uuid)
    RETURNS SETOF event_solved_score
    LANGUAGE sql
    STABLE
AS
$$
WITH charge AS (
    SELECT COALESCE((SELECT config.hint_charge_mode FROM event_configs config WHERE config.event_id = p_event_id), 0) AS mode
), visible_teams AS (
    -- the number of teams that are not hidden: one for the whole read, it does not depend on the solve
    SELECT count(*) AS teams FROM event_teams WHERE event_id = p_event_id AND NOT hidden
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
               (SELECT teams FROM visible_teams))) AS population,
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

DO
$$
    BEGIN
        EXECUTE 'CREATE VIEW event_solved_scores AS
            SELECT score.event_id, score.event_team_id, score.team_challenge_id,
                   score.event_challenge_id, score.solved_at, score.points, score.solve
            FROM events e
            CROSS JOIN LATERAL event_solved_scores_at(e.id, NULL, NULL) score';
    END
$$;

DROP FUNCTION event_answer_is_flag(jsonb);

ALTER TABLE events
    DROP COLUMN first_solve_bonus_1,
    DROP COLUMN first_solve_bonus_2,
    DROP COLUMN first_solve_bonus_3;
