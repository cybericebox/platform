-- A hidden team is in no statistics: it leaves no new variant marks. Marks it left before are skipped when read.
CREATE OR REPLACE FUNCTION exercise_variant_stats_issue() RETURNS trigger
    LANGUAGE plpgsql
AS
$$
BEGIN
    BEGIN
        INSERT INTO exercise_variant_issue_marks (event_team_id, exercise_version_id, variant_id)
        SELECT NEW.event_team_id, ee.exercise_version_id, x.variant_id
        FROM event_teams team
                 JOIN event_challenges ec ON ec.id = NEW.event_challenge_id
                 JOIN event_exercises ee ON ee.id = ec.event_exercise_id
                 JOIN exercise_versions v ON v.id = ee.exercise_version_id
                 CROSS JOIN LATERAL (SELECT exercise_variant_stats_variant_id(v.variants, NEW.variant_index) AS variant_id) x
        WHERE team.id = NEW.event_team_id
          AND NOT team.moderators
          AND NOT team.hidden
          AND x.variant_id IS NOT NULL
        ON CONFLICT DO NOTHING;
    EXCEPTION
        WHEN OTHERS THEN RAISE WARNING 'exercise_variant_stats: issue mark skipped: %', SQLERRM;
    END;
    RETURN NULL;
END
$$;

CREATE OR REPLACE FUNCTION exercise_variant_stats_solve() RETURNS trigger
    LANGUAGE plpgsql
AS
$$
BEGIN
    BEGIN
        INSERT INTO exercise_variant_solve_marks (event_team_id, exercise_version_id, variant_id, task_id)
        SELECT tc.event_team_id, ee.exercise_version_id, x.variant_id, ec.task_id
        FROM team_challenges tc
                 JOIN event_teams team ON team.id = tc.event_team_id AND NOT team.moderators AND NOT team.hidden
                 JOIN event_challenges ec ON ec.id = tc.event_challenge_id
                 JOIN event_exercises ee ON ee.id = ec.event_exercise_id
                 JOIN exercise_versions v ON v.id = ee.exercise_version_id
                 CROSS JOIN LATERAL (SELECT exercise_variant_stats_variant_id(v.variants, tc.variant_index) AS variant_id) x
        WHERE tc.id = NEW.team_challenge_id
          AND x.variant_id IS NOT NULL
        ON CONFLICT DO NOTHING;
    EXCEPTION
        WHEN OTHERS THEN RAISE WARNING 'exercise_variant_stats: solve mark skipped: %', SQLERRM;
    END;
    RETURN NULL;
END
$$;

