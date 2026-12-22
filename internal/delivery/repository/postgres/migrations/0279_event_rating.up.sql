-- The overall rating of an event (the cumulative rating): the weight of a part.
--
-- The rating itself is never stored: it is a function of the solves, the teams of the parts and these weights, and all of
-- them change after a part closes (a verdict annulled, a task rescored, a team admitted late). Weight 0 keeps a part out of
-- the overall rating; the default 1 makes the parts equal. A part of the type Attack-Defense has no game yet and is
-- created with weight 0 by the code.

ALTER TABLE event_stages
    ADD COLUMN rating_weight smallint NOT NULL DEFAULT 1,
    ADD CONSTRAINT event_stages_rating_weight_check CHECK (rating_weight BETWEEN 0 AND 100);

UPDATE event_stages SET rating_weight = 0 WHERE kind = 1;

-- The overall rating of an event as of a moment, in one read: one row per counted team and part the team takes part in,
-- with the rating of the team in that part and its overall rating and place. A team that takes part in no part has one row
-- with a NULL stage_id. Ratings are numeric inside and leave as double precision; places are decided on the exact numbers.
--
-- A part counts when it has started at the moment (the cutoff, or now) and has weight > 0. The best score of a part is over
-- the counted teams the part includes; best <= 0 gives everybody 0 and the weight stays in the divisor. A team the part
-- does not include gets 0 there and the weight stays in the divisor too. Ties of the overall rating: the earlier last solve,
-- then the team id (the rule of the scoreboard). Tasks outside any part are not part of any rating.
CREATE TYPE event_rating_cell AS
(
    team_id uuid,
    stage_id uuid,
    weight integer,
    points bigint,
    part_last_solve_at timestamptz,
    part_rating double precision,
    part_place integer,
    overall_rating double precision,
    overall_last_solve_at timestamptz,
    overall_place integer
);

CREATE FUNCTION event_rating_cells(p_event_id uuid, p_cutoff timestamptz)
    RETURNS SETOF event_rating_cell
    LANGUAGE sql
    STABLE
AS
$$
WITH moment AS (
    SELECT COALESCE(p_cutoff, now()) AS at
), parts AS (
    SELECT s.id AS stage_id, s.rating_weight::integer AS weight
    FROM event_stages s, moment
    WHERE s.event_id = p_event_id
      AND s.kind = 0
      AND s.rating_weight > 0
      AND event_started(s.opens_at, s.start_mode, s.started_at, moment.at)
), teams AS (
    SELECT t.id AS team_id
    FROM event_teams t
    WHERE t.event_id = p_event_id
      AND event_team_visible(t.hidden, t.moderators, t.event_id, t.individual, t.admitted_manually, t.admission_locked, t.member_count)
), part_points AS (
    SELECT score.event_team_id AS team_id, ee.stage_id,
           sum(score.points)::bigint AS points,
           max(score.solved_at) FILTER (WHERE score.solve) AS last_solve_at
    FROM event_solved_scores_at(p_event_id, p_cutoff, NULL) score
    JOIN event_challenges ec ON ec.id = score.event_challenge_id
    JOIN event_exercises ee ON ee.id = ec.event_exercise_id
    WHERE ee.stage_id IN (SELECT stage_id FROM parts)
    GROUP BY score.event_team_id, ee.stage_id
), cells AS (
    SELECT p.stage_id, p.weight, t.team_id,
           COALESCE(pp.points, 0)::bigint AS points,
           pp.last_solve_at
    FROM parts p
    CROSS JOIN teams t
    LEFT JOIN part_points pp ON pp.team_id = t.team_id AND pp.stage_id = p.stage_id
    WHERE event_stage_includes(p.stage_id, t.team_id)
), best AS (
    SELECT stage_id, max(points) AS best
    FROM cells
    GROUP BY stage_id
), rated AS (
    SELECT c.*,
           CASE WHEN b.best <= 0 THEN 0::numeric
                ELSE 100::numeric * greatest(c.points, 0) / b.best END AS rating
    FROM cells c
    JOIN best b ON b.stage_id = c.stage_id
), total AS (
    SELECT COALESCE(sum(weight), 0)::numeric AS weight FROM parts
), overall AS (
    SELECT t.team_id,
           CASE WHEN total.weight = 0 THEN 0::numeric
                ELSE COALESCE(sum(r.weight * r.rating), 0) / total.weight END AS rating,
           max(r.last_solve_at) AS last_solve_at
    FROM teams t
    CROSS JOIN total
    LEFT JOIN rated r ON r.team_id = t.team_id
    GROUP BY t.team_id, total.weight
), placed AS (
    SELECT o.*, (row_number() OVER (ORDER BY o.rating DESC, o.last_solve_at ASC NULLS LAST, o.team_id ASC))::integer AS place
    FROM overall o
), part_placed AS (
    SELECT r.*, (row_number() OVER (PARTITION BY r.stage_id ORDER BY r.points DESC, r.last_solve_at ASC NULLS LAST, r.team_id ASC))::integer AS part_place
    FROM rated r
)
SELECT placed.team_id AS team_id,
       pp.stage_id AS stage_id,
       COALESCE(pp.weight, 0)::integer AS weight,
       COALESCE(pp.points, 0)::bigint AS points,
       pp.last_solve_at AS part_last_solve_at,
       COALESCE(pp.rating, 0)::float8 AS part_rating,
       COALESCE(pp.part_place, 0)::integer AS part_place,
       placed.rating::float8 AS overall_rating,
       placed.last_solve_at AS overall_last_solve_at,
       placed.place AS overall_place
FROM placed
LEFT JOIN part_placed pp ON pp.team_id = placed.team_id
ORDER BY placed.place ASC, pp.stage_id ASC
$$;

-- A list of the teams of a part may come from the first places of the rating (the preview "who goes on").
ALTER TABLE event_stage_teams
    DROP CONSTRAINT event_stage_teams_reason_code_check,
    ADD CONSTRAINT event_stage_teams_reason_code_check CHECK (reason_code IN ('manual', 'took_part', 'all_of_part', 'top_of_rating'));
