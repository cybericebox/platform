-- What a module fits, by the content of its published version (the one an event pins), first variant (every variant
-- has the same kinds of check): competition = every practice task is answered by a flag and there is at least one;
-- not_for_events = a task is checked by the state of the lab; mixed = everything else, theory alone included. '' when
-- the module has no published version.
CREATE FUNCTION exercise_variants_practice(p_variants jsonb)
    RETURNS SETOF jsonb
    LANGUAGE sql
    IMMUTABLE
AS
$$
SELECT task.value
FROM jsonb_array_elements(CASE
                              WHEN jsonb_typeof(p_variants -> 0 -> 'tasks') = 'array' THEN p_variants -> 0 -> 'tasks'
                              ELSE '[]'::jsonb END) AS task(value)
WHERE task.value ->> 'kind' IS DISTINCT FROM 'theory'
$$;

CREATE FUNCTION exercise_version_fit(p_version_id uuid)
    RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT COALESCE((SELECT CASE
                            WHEN jsonb_path_exists(version.variants, '$[0].tasks[*].check.state ? (@.type() == "object")')
                                THEN 'not_for_events'
                            WHEN (SELECT count(*) > 0 AND bool_and(COALESCE(task #>> '{check,answer,type}' = 'flag', false))
                                  FROM exercise_variants_practice(version.variants) AS task)
                                THEN 'competition'
                            ELSE 'mixed' END
                 FROM exercise_versions version
                 WHERE version.id = p_version_id), '')
$$;

-- The practice tasks of a mixed module that are not answered by a flag (the warning when it is added to an event).
CREATE FUNCTION exercise_version_without_flag(p_version_id uuid)
    RETURNS integer
    LANGUAGE sql
    STABLE
AS
$$
SELECT CASE
           WHEN exercise_version_fit(p_version_id) = 'mixed'
               THEN (SELECT count(*)::integer
                     FROM exercise_versions version,
                          exercise_variants_practice(version.variants) AS task
                     WHERE version.id = p_version_id
                       AND task #>> '{check,answer,type}' IS DISTINCT FROM 'flag')
           ELSE 0 END
$$;
