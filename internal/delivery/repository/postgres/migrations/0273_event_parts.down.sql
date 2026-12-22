DROP FUNCTION event_team_part_phase(uuid, uuid, timestamptz, timestamptz, smallint, timestamptz, timestamptz);
DROP FUNCTION event_stage_includes(uuid, uuid);
DROP TABLE event_stage_teams;

CREATE FUNCTION event_stage_phase(opens_at timestamptz, closes_at timestamptz, returnable boolean, at timestamptz)
    RETURNS smallint
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT CASE WHEN opens_at IS NULL THEN 1
            WHEN at < opens_at THEN 0
            WHEN at < closes_at THEN 1
            WHEN returnable THEN 2
            ELSE 3 END::smallint
$$;

ALTER TABLE event_stages
    ADD COLUMN returnable boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION event_stage_epoch(event uuid, at timestamptz)
    RETURNS integer
    LANGUAGE sql STABLE
AS
$$
SELECT (count(*) FILTER (WHERE s.opens_at <= at)
        + count(*) FILTER (WHERE NOT s.returnable AND s.closes_at <= at))::integer
FROM event_stages s
WHERE s.event_id = event
$$;

DROP FUNCTION event_part_phase(timestamptz, timestamptz, smallint, timestamptz, timestamptz);
DROP FUNCTION event_started(timestamptz, smallint, timestamptz, timestamptz);

ALTER TABLE event_stages
    DROP CONSTRAINT event_stages_kind_check,
    DROP CONSTRAINT event_stages_start_mode_check,
    DROP CONSTRAINT event_stages_countdown_check,
    DROP CONSTRAINT event_stages_started_check,
    DROP CONSTRAINT event_stages_planned_check,
    DROP CONSTRAINT event_stages_participants_mode_check,
    DROP CONSTRAINT event_stages_solves_visibility_check,
    DROP CONSTRAINT event_stages_team_detail_check,
    DROP COLUMN kind, DROP COLUMN start_mode, DROP COLUMN started_at, DROP COLUMN planned_opens_at, DROP COLUMN planned_closes_at,
    DROP COLUMN countdown_seconds, DROP COLUMN participants_mode, DROP COLUMN keep_readable,
    DROP COLUMN solves_visibility, DROP COLUMN show_own_points, DROP COLUMN team_detail;

ALTER TABLE events
    DROP CONSTRAINT events_start_mode_check,
    DROP CONSTRAINT events_countdown_check,
    DROP CONSTRAINT events_started_check,
    DROP CONSTRAINT events_planned_check,
    DROP COLUMN start_mode, DROP COLUMN started_at, DROP COLUMN planned_start_at, DROP COLUMN planned_finish_at, DROP COLUMN countdown_seconds, DROP COLUMN ready_by;

CREATE TABLE team_challenge_practice_solves
(
    team_challenge_id uuid        PRIMARY KEY REFERENCES team_challenges (id) ON DELETE CASCADE,
    solved_at         timestamptz NOT NULL
);
ALTER TABLE challenge_attempts ADD COLUMN practice boolean NOT NULL DEFAULT false;

CREATE VIEW effective_challenge_attempts_all AS
SELECT ca.id,
       ca.event_id,
       ca.event_team_id,
       ca.team_challenge_id,
       ca.user_id,
       ca.answer,
       ca.correct AS automatic_correct,
       ca.received_at,
       ca.created_at,
       COALESCE(latest.id, '00000000-0000-0000-0000-000000000000'::uuid) AS decision_id,
       COALESCE(latest.decision, 0) AS decision,
       COALESCE(latest.reason, '')::text AS decision_reason,
       COALESCE(latest.decided_by, '00000000-0000-0000-0000-000000000000'::uuid) AS decided_by,
       COALESCE(latest.decided_at, 'epoch'::timestamptz) AS decided_at,
       CASE COALESCE(latest.decision, 0)
           WHEN 1 THEN TRUE
           WHEN 2 THEN FALSE
           ELSE ca.correct
       END::boolean AS effective_correct,
       ca.practice
FROM challenge_attempts ca
LEFT JOIN LATERAL (
    SELECT cad.id, cad.decision, cad.reason, cad.decided_by, cad.decided_at
    FROM challenge_attempt_decisions cad
    WHERE cad.challenge_attempt_id = ca.id
    ORDER BY cad.decided_at DESC, cad.id DESC
    LIMIT 1
) latest ON TRUE;

CREATE OR REPLACE VIEW effective_challenge_attempts AS
SELECT id, event_id, event_team_id, team_challenge_id, user_id, answer, automatic_correct, received_at, created_at, decision_id, decision, decision_reason, decided_by, decided_at, effective_correct
FROM effective_challenge_attempts_all
WHERE NOT practice;
