-- Five task difficulty levels: elementary, easy, medium, hard, expert. "trivial" joins "elementary" and "insane" is
-- renamed to "expert". Points already stored in tasks of events are not recalculated. The event journal is history and
-- keeps the names it was written with.

-- The stored mean level changes its scale (1..6 to 1..5), and a generated column does not follow a new function body.
ALTER TABLE exercise_versions
    DROP COLUMN avg_difficulty;

-- jsonb prints a key as "difficulty": "value", and a quote inside a string is always escaped, so these replacements
-- reach the task level only.
UPDATE exercise_versions
SET variants = replace(replace(variants::text, '"difficulty": "trivial"', '"difficulty": "elementary"'),
                       '"difficulty": "insane"', '"difficulty": "expert"')::jsonb
WHERE jsonb_path_exists(variants, '$[*].tasks[*] ? (@.difficulty == "trivial" || @.difficulty == "insane")');

UPDATE event_challenges
SET snapshot = jsonb_set(snapshot, '{difficulty}',
                         CASE snapshot ->> 'difficulty' WHEN 'trivial' THEN '"elementary"'::jsonb ELSE '"expert"'::jsonb END)
WHERE snapshot ->> 'difficulty' IN ('trivial', 'insane');

UPDATE team_challenges
SET snapshot = jsonb_set(snapshot, '{difficulty}',
                         CASE snapshot ->> 'difficulty' WHEN 'trivial' THEN '"elementary"'::jsonb ELSE '"expert"'::jsonb END)
WHERE snapshot ->> 'difficulty' IN ('trivial', 'insane');

-- The points table of every event: the merged level takes the value of the former "trivial" (the former default of it
-- is the new default of "elementary").
UPDATE events
SET points_by_difficulty =
        (points_by_difficulty - 'trivial' - 'insane')
            || jsonb_build_object(
                'elementary', COALESCE(points_by_difficulty -> 'trivial', points_by_difficulty -> 'elementary', '100'),
                'expert', COALESCE(points_by_difficulty -> 'insane', '800'));

ALTER TABLE events
    ALTER COLUMN points_by_difficulty
        SET DEFAULT '{"elementary": 100, "easy": 200, "medium": 300, "hard": 500, "expert": 800}';

CREATE OR REPLACE FUNCTION exercise_variants_avg_difficulty(p_variants jsonb)
    RETURNS numeric
    LANGUAGE sql
    IMMUTABLE
    PARALLEL SAFE
AS
$$
SELECT round(avg(CASE task ->> 'difficulty'
                     WHEN 'elementary' THEN 1
                     WHEN 'easy' THEN 2
                     WHEN 'medium' THEN 3
                     WHEN 'hard' THEN 4
                     WHEN 'expert' THEN 5
                 END), 2)
FROM jsonb_array_elements(CASE
                              WHEN jsonb_typeof(p_variants) = 'array'
                                  AND jsonb_typeof(p_variants -> 0 -> 'tasks') = 'array'
                                  THEN p_variants -> 0 -> 'tasks'
                              ELSE '[]'::jsonb
                          END) AS task
$$;

ALTER TABLE exercise_versions
    ADD COLUMN avg_difficulty numeric(3, 2) GENERATED ALWAYS AS (exercise_variants_avg_difficulty(variants)) STORED;
