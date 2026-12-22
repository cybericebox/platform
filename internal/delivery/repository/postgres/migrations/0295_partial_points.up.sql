-- Scores follow from the solves alone, so every scoring setting may change at any time; and partial points for choice and
-- matching questions, a setting of the event, off unless turned on.
ALTER TABLE event_configs
    ADD COLUMN partial_points boolean NOT NULL DEFAULT false;

-- Each improvement of a team's share on a question it has not solved (thousandths), so that results as of a moment show
-- the best of that moment. Rebuilt from the attempts, as the solve is.
CREATE TABLE team_challenge_partials
(
    team_challenge_id uuid        NOT NULL REFERENCES team_challenges (id) ON DELETE CASCADE,
    credit            smallint    NOT NULL CHECK (credit BETWEEN 1 AND 999),
    reached_at        timestamptz NOT NULL,
    PRIMARY KEY (team_challenge_id, credit)
);

-- "Close now" moves closes_at; time decay keeps running over the window that was planned.
ALTER TABLE event_stages
    ADD COLUMN closed_early_from timestamptz;

CREATE OR REPLACE FUNCTION event_solved_scores_at(p_event_id uuid, p_cutoff timestamptz, p_include_team uuid)
    RETURNS SETOF event_solved_score
    LANGUAGE sql
    STABLE
AS
$$
WITH charge AS (
    SELECT COALESCE((SELECT config.hint_charge_mode FROM event_configs config WHERE config.event_id = p_event_id), 0) AS mode
), bonus_setting AS (
    -- the percents of the maximum of a task for the first, second and third accepted solve; off when all are zero, and in
    -- the event modes by order and by time (they reward the early solve already)
    SELECT first_solve_bonus_1 AS first, first_solve_bonus_2 AS second, first_solve_bonus_3 AS third,
           (scoring_mode IN (0, 1) AND first_solve_bonus_1 + first_solve_bonus_2 + first_solve_bonus_3 > 0) AS active
    FROM events WHERE id = p_event_id
), placed_teams AS MATERIALIZED (
    -- the teams that take a place: those of the results, asked once per team and only while the bonus is on
    SELECT team.id FROM event_teams team, bonus_setting
    WHERE team.event_id = p_event_id AND bonus_setting.active
      AND event_team_visible(team.hidden, team.moderators, team.event_id, team.individual,
                             team.admitted_manually, team.admission_locked, team.member_count)
), visible_teams AS (
    -- the number of teams that are not hidden: one for the whole read, it does not depend on the solve
    SELECT count(*) AS teams FROM event_teams WHERE event_id = p_event_id AND NOT hidden
), solves AS (
    SELECT tc.event_id, tc.event_team_id, tc.id AS team_challenge_id,
           tc.event_challenge_id, solved.solved_at,
           team.hidden,
           -- time decay runs over the window of the stage of the set, else of the event, to the PLANNED finish: a finish
           -- by hand has its own column, and the archive (which moves finish_at) keeps the plan in its snapshot
           COALESCE(stage.opens_at, e.start_at) AS decay_from,
           COALESCE(stage.closed_early_from, stage.closes_at, archived.finish_at, e.finish_at) AS decay_to,
           ec.points AS task_points,
           -- only a task answered by a flag scores dynamically; every other one has the value of the task
           CASE WHEN ec.task_type <> 0 THEN 0
                WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.scoring_mode
                ELSE ec.scoring_mode END AS scoring_mode,
           -- the maximum of a task is its own value; a dynamic mode goes down to a percent of it
           round(ec.points * (CASE WHEN e.force_event_scoring OR ec.scoring_mode IS NULL THEN e.dynamic_min_percent
                                   ELSE ec.dynamic_min_percent END) / 100.0)::integer AS min_points,
           ec.points AS max_points,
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
           frozen.points AS frozen_points,
           placed.id IS NOT NULL AS takes_place,
           -- the place among the teams of the results, by the moment of the accepted solve
           count(*) FILTER (WHERE placed.id IS NOT NULL) OVER (
               PARTITION BY tc.event_challenge_id
               ORDER BY solved.solved_at, tc.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS bonus_place,
           ec.task_type = 0 AS flag_answer
    FROM team_challenge_solves solved
    JOIN team_challenges tc ON tc.id = solved.team_challenge_id
    JOIN event_teams team ON team.id = tc.event_team_id
    JOIN event_challenges ec ON ec.id = tc.event_challenge_id
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
    JOIN events e ON e.id = tc.event_id
    LEFT JOIN event_stages stage ON stage.id = ee.stage_id
    LEFT JOIN event_archive_snapshots archived ON archived.event_id = e.id
    CROSS JOIN bonus_setting
    LEFT JOIN placed_teams placed ON placed.id = tc.event_team_id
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
           ceil(population::numeric * floor_percent::numeric / 100) AS ladder_floor_units,
           -- NULL without a window: the task is then worth its minimum
           CASE WHEN decay_to > decay_from THEN
               least(1::numeric, greatest(0::numeric,
                     extract(epoch FROM solved_at - decay_from) / extract(epoch FROM decay_to - decay_from)))
           END AS time_progress
    FROM solves
), ranked AS (
    SELECT progress.*,
           least(1::numeric, greatest(0::numeric,
                 (visible_rank - 1)::numeric / greatest(1::numeric, ladder_floor_units - 1))) AS ladder_progress
    FROM progress
), rewarded AS (
    SELECT ranked.*,
           CASE WHEN takes_place AND flag_answer AND scoring_mode IN (0, 1) AND bonus_place <= 3
                THEN round(task_points
                           * (CASE bonus_place WHEN 1 THEN bonus_setting.first WHEN 2 THEN bonus_setting.second ELSE bonus_setting.third END)
                           / 100.0)::integer
                ELSE 0 END AS bonus
    FROM ranked
    CROSS JOIN bonus_setting
)
SELECT event_id, event_team_id, team_challenge_id, event_challenge_id, solved_at,
       COALESCE(frozen_points, bonus + greatest(0, (CASE WHEN hidden THEN task_points
            WHEN scoring_mode = 1 THEN round(max_points - (max_points - min_points) *
                 power(popularity_progress, 2) * (3 - 2 * popularity_progress))::integer
            WHEN scoring_mode = 2 THEN
                CASE WHEN ladder_floor_units <= 1 THEN min_points
                     ELSE round(max_points - (max_points - min_points) *
                          power(ladder_progress, 2) * (3 - 2 * ladder_progress))::integer END
            WHEN scoring_mode = 3 THEN
                CASE WHEN time_progress IS NULL THEN min_points
                     ELSE round(max_points - (max_points - min_points) *
                          power(time_progress, 2) * (3 - 2 * time_progress))::integer END
            ELSE task_points END) - hint_cost))::integer AS points,
       true AS solve,
       -- the frozen points of a withdrawn question already hold the bonus: it is never added twice
       least(bonus, COALESCE(frozen_points, bonus))::integer AS bonus
FROM rewarded
UNION ALL
SELECT unlock.event_id, unlock.event_team_id, unlock.team_challenge_id, unlock.event_challenge_id,
       unlock.unlocked_at, (-unlock.cost)::integer, false, 0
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
UNION ALL
-- Partial credit (when the event gives it): the best share a team has earned on a choice or a matching question it has
-- not solved. Never a solve. The hints taken by then come off it as they come off a solve.
SELECT tc.event_id, tc.event_team_id, tc.id, tc.event_challenge_id, best.reached_at,
       COALESCE(frozen.points, greatest(0, round(ec.points * best.credit / 1000.0)::integer
           - CASE WHEN (SELECT mode FROM charge) = 0 THEN
                 (SELECT COALESCE(sum(unlock.cost), 0)
                  FROM team_challenge_hint_unlocks unlock
                  WHERE unlock.team_challenge_id = tc.id
                    AND unlock.unlocked_at <= best.reached_at
                    AND NOT EXISTS (SELECT 1 FROM event_correction_hint_refunds refund
                                    JOIN event_question_standing_corrections standing ON standing.id = refund.correction_id
                                    WHERE refund.team_challenge_id = unlock.team_challenge_id AND refund.hint_id = unlock.hint_id))::integer
             ELSE 0 END))::integer,
       false, 0
FROM (SELECT DISTINCT ON (partial.team_challenge_id) partial.team_challenge_id, partial.credit, partial.reached_at
      FROM team_challenge_partials partial
      JOIN team_challenges t ON t.id = partial.team_challenge_id
      WHERE (SELECT config.partial_points FROM event_configs config WHERE config.event_id = p_event_id)
        AND t.event_id = p_event_id
        AND (p_cutoff IS NULL OR partial.reached_at < p_cutoff OR t.event_team_id = p_include_team)
      ORDER BY partial.team_challenge_id, partial.credit DESC) best
JOIN team_challenges tc ON tc.id = best.team_challenge_id
JOIN event_challenges ec ON ec.id = tc.event_challenge_id
JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
LEFT JOIN event_question_standing_corrections withdrawal ON withdrawal.event_challenge_id = ec.id AND withdrawal.kind = 2
LEFT JOIN event_correction_frozen_points frozen ON frozen.correction_id = withdrawal.id AND frozen.team_challenge_id = tc.id
WHERE COALESCE(withdrawal.withdraw_mode, 0) <> 2
  AND NOT EXISTS (SELECT 1 FROM team_challenge_solves solved
                  WHERE solved.team_challenge_id = tc.id
                    AND (p_cutoff IS NULL OR solved.solved_at < p_cutoff OR tc.event_team_id = p_include_team))
$$;

-- The points of a solve are not kept: the function above computes them when they are read.
ALTER TABLE team_challenge_solves
    DROP COLUMN awarded_points;
