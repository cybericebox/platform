CREATE FUNCTION event_answer_is_flag(p_snapshot jsonb)
    RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
AS
$$
SELECT COALESCE(p_snapshot -> 'answer' ->> 'type', 'flag') = 'flag'
   AND NOT COALESCE((p_snapshot -> 'answer' ->> 'reviewed')::boolean, false)
$$;

ALTER TABLE event_challenges DROP CONSTRAINT event_challenges_scoring_profile_check;
ALTER TABLE event_challenges RENAME COLUMN dynamic_min_percent TO dynamic_min_points;
ALTER TABLE event_challenges ADD COLUMN dynamic_max_points integer;
UPDATE event_challenges SET dynamic_min_points = 0, dynamic_max_points = points WHERE dynamic_min_points IS NOT NULL;
ALTER TABLE event_challenges
    ADD CONSTRAINT event_challenges_scoring_profile_check CHECK (
        (COALESCE(scoring_mode, 0) = 0 AND dynamic_algorithm IS NULL AND dynamic_min_points IS NULL
            AND dynamic_max_points IS NULL AND dynamic_floor_at_percent IS NULL)
        OR (scoring_mode IN (1, 2, 3) AND dynamic_algorithm IS NOT NULL
            AND dynamic_min_points IS NOT NULL AND dynamic_max_points IS NOT NULL
            AND dynamic_floor_at_percent IS NOT NULL AND dynamic_algorithm IN (0, 1, 2)
            AND dynamic_min_points >= 0 AND dynamic_max_points > dynamic_min_points
            AND dynamic_floor_at_percent BETWEEN 1 AND 100)
    );

ALTER TABLE events DROP CONSTRAINT events_dynamic_bounds_check;
ALTER TABLE events RENAME COLUMN dynamic_min_percent TO dynamic_min_points;
ALTER TABLE events
    ADD COLUMN dynamic_max_points integer NOT NULL DEFAULT 100,
    ADD COLUMN static_points integer DEFAULT 100,
    ALTER COLUMN dynamic_min_points SET DEFAULT 1;
UPDATE events SET dynamic_min_points = 1;
ALTER TABLE events
    ADD CONSTRAINT events_dynamic_bounds_check CHECK (
        dynamic_min_points >= 0 AND dynamic_max_points > dynamic_min_points AND dynamic_floor_at_percent BETWEEN 1 AND 100),
    ADD CONSTRAINT events_static_points_check CHECK (static_points IS NULL OR static_points > 0),
    ADD CONSTRAINT events_static_points_required_check CHECK (scoring_mode <> 0 OR static_points IS NOT NULL);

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
           frozen.points AS frozen_points,
           placed.id IS NOT NULL AS takes_place,
           -- the place among the teams of the results, by the moment of the accepted solve
           count(*) FILTER (WHERE placed.id IS NOT NULL) OVER (
               PARTITION BY tc.event_challenge_id
               ORDER BY solved.solved_at, tc.id ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
           ) AS bonus_place,
           CASE WHEN bonus_setting.active THEN event_answer_is_flag(tc.snapshot) ELSE false END AS flag_answer
    FROM team_challenge_solves solved
    JOIN team_challenges tc ON tc.id = solved.team_challenge_id
    JOIN event_teams team ON team.id = tc.event_team_id
    JOIN event_challenges ec ON ec.id = tc.event_challenge_id
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id AND ee.status <> 2
    JOIN events e ON e.id = tc.event_id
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
           ceil(population::numeric * floor_percent::numeric / 100) AS ladder_floor_units
    FROM solves
), ranked AS (
    SELECT progress.*,
           least(1::numeric, greatest(0::numeric,
                 (visible_rank - 1)::numeric / greatest(1::numeric, ladder_floor_units - 1))) AS ladder_progress
    FROM progress
), rewarded AS (
    SELECT ranked.*,
           CASE WHEN takes_place AND flag_answer AND scoring_mode IN (0, 1) AND bonus_place <= 3
                THEN round((CASE WHEN scoring_mode = 1 THEN max_points ELSE static_points END)
                           * (CASE bonus_place WHEN 1 THEN bonus_setting.first WHEN 2 THEN bonus_setting.second ELSE bonus_setting.third END)
                           / 100.0)::integer
                ELSE 0 END AS bonus
    FROM ranked
    CROSS JOIN bonus_setting
)
SELECT event_id, event_team_id, team_challenge_id, event_challenge_id, solved_at,
       COALESCE(frozen_points, bonus + greatest(0, (CASE WHEN hidden THEN static_points
            WHEN scoring_mode = 1 THEN round(max_points - (max_points - min_points) *
                 power(popularity_progress, 2) * (3 - 2 * popularity_progress))::integer
            WHEN scoring_mode = 2 THEN
                CASE WHEN ladder_floor_units <= 1 THEN min_points
                     ELSE round(max_points - (max_points - min_points) *
                          power(ladder_progress, 2) * (3 - 2 * ladder_progress))::integer END
            ELSE COALESCE(awarded_points, static_points) END) - hint_cost))::integer AS points,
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
$$;
ALTER TABLE event_challenges DROP COLUMN points_manual;
ALTER TABLE events DROP COLUMN points_by_difficulty;
