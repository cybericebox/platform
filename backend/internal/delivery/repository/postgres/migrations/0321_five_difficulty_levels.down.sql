-- Back to six levels: "expert" becomes "insane". The former "trivial" tasks stay "elementary": the merge cannot be undone.
ALTER TABLE exercise_versions
    DROP COLUMN avg_difficulty;

UPDATE exercise_versions
SET variants = replace(variants::text, '"difficulty": "expert"', '"difficulty": "insane"')::jsonb
WHERE jsonb_path_exists(variants, '$[*].tasks[*] ? (@.difficulty == "expert")');

UPDATE event_challenges
SET snapshot = jsonb_set(snapshot, '{difficulty}', '"insane"')
WHERE snapshot ->> 'difficulty' = 'expert';

UPDATE team_challenges
SET snapshot = jsonb_set(snapshot, '{difficulty}', '"insane"')
WHERE snapshot ->> 'difficulty' = 'expert';

UPDATE events
SET points_by_difficulty =
        (points_by_difficulty - 'expert')
            || jsonb_build_object(
                'trivial', COALESCE(points_by_difficulty -> 'elementary', '100'),
                'insane', COALESCE(points_by_difficulty -> 'expert', '800'));

ALTER TABLE events
    ALTER COLUMN points_by_difficulty
        SET DEFAULT '{"elementary": 50, "trivial": 100, "easy": 200, "medium": 300, "hard": 500, "insane": 800}';

CREATE OR REPLACE FUNCTION exercise_variants_avg_difficulty(p_variants jsonb)
    RETURNS numeric
    LANGUAGE sql
    IMMUTABLE
    PARALLEL SAFE
AS
$$
SELECT round(avg(CASE task ->> 'difficulty'
                     WHEN 'elementary' THEN 1
                     WHEN 'trivial' THEN 2
                     WHEN 'easy' THEN 3
                     WHEN 'medium' THEN 4
                     WHEN 'hard' THEN 5
                     WHEN 'insane' THEN 6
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
