-- Wave 2 of the event redesign: parts of an event.
--
-- 1. The returnable stage goes, with everything that only served it: the practice attempts, the practice solves and
--    the view that hid them. A closed part keeps its tasks readable and takes no answers.
-- 2. Start by the button: the event and every part may start when the organizer presses the button. The press writes the
--    real start (T0 = the database clock + the countdown) over the planned one, keeps the plan, and moves the end so the
--    duration is kept (or keeps the end). Every reader of start_at is right after the press; the readers that mean
--    "has it started" ask event_started / event_part_phase, which are false in the button mode until the press.
-- 3. A part has a type, a countdown, who takes part, whether finished tasks stay readable and its own visibility settings.

-- 1. returnable and practice --------------------------------------------------------------------------------------------

DELETE FROM challenge_attempts WHERE practice;

CREATE OR REPLACE VIEW effective_challenge_attempts AS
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
       END::boolean AS effective_correct
FROM challenge_attempts ca
LEFT JOIN LATERAL (
    SELECT cad.id, cad.decision, cad.reason, cad.decided_by, cad.decided_at
    FROM challenge_attempt_decisions cad
    WHERE cad.challenge_attempt_id = ca.id
    ORDER BY cad.decided_at DESC, cad.id DESC
    LIMIT 1
) latest ON TRUE;

DROP VIEW effective_challenge_attempts_all;
ALTER TABLE challenge_attempts DROP COLUMN practice;
DROP TABLE team_challenge_practice_solves;

-- 2. the button ---------------------------------------------------------------------------------------------------------

ALTER TABLE events
    ADD COLUMN start_mode        smallint    NOT NULL DEFAULT 0,
    ADD COLUMN started_at        timestamptz,
    ADD COLUMN planned_start_at  timestamptz,
    ADD COLUMN planned_finish_at timestamptz,
    ADD COLUMN countdown_seconds integer     NOT NULL DEFAULT 10,
    ADD COLUMN ready_by          timestamptz,
    ADD CONSTRAINT events_start_mode_check CHECK (start_mode IN (0, 1)),
    ADD CONSTRAINT events_countdown_check CHECK (countdown_seconds BETWEEN 0 AND 120),
    ADD CONSTRAINT events_started_check CHECK (start_mode = 1 OR (started_at IS NULL AND planned_start_at IS NULL AND planned_finish_at IS NULL)),
    ADD CONSTRAINT events_planned_check CHECK ((started_at IS NULL) = (planned_start_at IS NULL));

ALTER TABLE event_stages
    DROP COLUMN returnable,
    ADD COLUMN kind              smallint    NOT NULL DEFAULT 0,
    ADD COLUMN start_mode        smallint    NOT NULL DEFAULT 0,
    ADD COLUMN started_at        timestamptz,
    ADD COLUMN planned_opens_at  timestamptz,
    ADD COLUMN planned_closes_at timestamptz,
    ADD COLUMN countdown_seconds integer     NOT NULL DEFAULT 10,
    ADD COLUMN participants_mode smallint    NOT NULL DEFAULT 0,
    ADD COLUMN keep_readable     boolean     NOT NULL DEFAULT true,
    ADD COLUMN solves_visibility text,
    ADD COLUMN show_own_points   boolean,
    ADD COLUMN team_detail       text,
    ADD CONSTRAINT event_stages_kind_check CHECK (kind IN (0, 1)),
    ADD CONSTRAINT event_stages_start_mode_check CHECK (start_mode IN (0, 1)),
    ADD CONSTRAINT event_stages_countdown_check CHECK (countdown_seconds BETWEEN 0 AND 120),
    ADD CONSTRAINT event_stages_started_check CHECK (start_mode = 1 OR (started_at IS NULL AND planned_opens_at IS NULL AND planned_closes_at IS NULL)),
    ADD CONSTRAINT event_stages_planned_check CHECK ((started_at IS NULL) = (planned_opens_at IS NULL)),
    ADD CONSTRAINT event_stages_participants_mode_check CHECK (participants_mode IN (0, 1)),
    ADD CONSTRAINT event_stages_solves_visibility_check CHECK (solves_visibility IN ('names', 'count', 'hidden')),
    ADD CONSTRAINT event_stages_team_detail_check CHECK (team_detail IN ('minimal', 'normal', 'full'));

-- A teams list of a part whose participants_mode is 1 (chosen). A team of the list is in; every other team is out.
CREATE TABLE event_stage_teams
(
    stage_id uuid        NOT NULL,
    event_id uuid        NOT NULL,
    team_id  uuid        NOT NULL REFERENCES event_teams (id) ON DELETE CASCADE,
    added_by uuid REFERENCES users (id) ON DELETE SET NULL,
    added_at timestamptz NOT NULL,
    -- why the team is on the list: a code the screen translates, and the organizer's own words beside it
    reason_code text     NOT NULL DEFAULT 'manual' CHECK (reason_code IN ('manual', 'took_part', 'all_of_part')),
    note     text        NOT NULL DEFAULT '',
    PRIMARY KEY (stage_id, team_id),
    FOREIGN KEY (stage_id, event_id) REFERENCES event_stages (id, event_id) ON DELETE CASCADE
);
CREATE INDEX event_stage_teams_team_idx ON event_stage_teams (team_id);

-- The event (or a part) has begun at at: on the schedule from its start, by the button only after the press.
CREATE FUNCTION event_started(start_at timestamptz, start_mode smallint, started_at timestamptz, at timestamptz)
    RETURNS boolean
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT (start_mode = 0 OR started_at IS NOT NULL) AND start_at <= at
$$;

-- Where a set stands relative to its part at at: 0 upcoming (also a part that was not pressed yet), 1 open, 3 closed
-- (the tasks stay visible; no answers, hints or machines). A set without a part (opens_at NULL) is open.
CREATE FUNCTION event_part_phase(opens_at timestamptz, closes_at timestamptz, start_mode smallint, started_at timestamptz, at timestamptz)
    RETURNS smallint
    LANGUAGE sql IMMUTABLE
AS
$$
SELECT CASE WHEN opens_at IS NULL THEN 1
            WHEN NOT event_started(opens_at, start_mode, started_at, at) THEN 0
            WHEN at < closes_at THEN 1
            ELSE 3 END::smallint
$$;

-- Number of part boundaries of an event that have passed: every opening and every end of a part that has begun. The lab
-- access sync stores the epoch it applied; a different epoch makes the sync dirty, so the sync job wakes at each boundary.
CREATE OR REPLACE FUNCTION event_stage_epoch(event uuid, at timestamptz)
    RETURNS integer
    LANGUAGE sql STABLE
AS
$$
SELECT (count(*) FILTER (WHERE event_started(s.opens_at, s.start_mode, s.started_at, at))
        + count(*) FILTER (WHERE event_started(s.opens_at, s.start_mode, s.started_at, at) AND s.closes_at <= at))::integer
FROM event_stages s
WHERE s.event_id = event
$$;

-- Does the team take part in the part: everybody, or the team is on the list.
CREATE FUNCTION event_stage_includes(stage uuid, team uuid)
    RETURNS boolean
    LANGUAGE sql STABLE
AS
$$
SELECT stage IS NULL
       OR NOT EXISTS (SELECT 1 FROM event_stages s WHERE s.id = stage AND s.participants_mode = 1)
       OR EXISTS (SELECT 1 FROM event_stage_teams t WHERE t.stage_id = stage AND t.team_id = team)
$$;

-- The phase of a part for one team: a team that is not in a part with chosen teams never sees it open (upcoming = hidden,
-- unreachable). A NULL team (a read that is not about a team) and a NULL part judge the part alone.
CREATE FUNCTION event_team_part_phase(stage uuid, team uuid, opens_at timestamptz, closes_at timestamptz, start_mode smallint,
                                      started_at timestamptz, at timestamptz)
    RETURNS smallint
    LANGUAGE sql STABLE
AS
$$
SELECT CASE
           WHEN team IS NOT NULL AND NOT event_stage_includes(stage, team) THEN 0::smallint
           ELSE event_part_phase(opens_at, closes_at, start_mode, started_at, at)
           END
$$;

DROP FUNCTION event_stage_phase(timestamptz, timestamptz, boolean, timestamptz);
