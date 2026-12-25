-- A page of an event can block things until a person confirms it (rules, a safety briefing). The setting is the
-- organiser's and is not part of the page draft: it holds at once. A confirmation keeps the confirmed version of the page
-- text, the time and the person (always the person themself); an organiser can only waive it, and a waiver keeps who,
-- when and why. A new version number asks everybody again.
CREATE TABLE event_page_gates
(
    page_id    uuid PRIMARY KEY REFERENCES event_pages (id) ON DELETE CASCADE,
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    blocks     jsonb       NOT NULL DEFAULT '[]'::jsonb,
    version    integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL
);

CREATE INDEX event_page_gates_event_idx ON event_page_gates (event_id);

CREATE TABLE event_page_confirmations
(
    page_id           uuid        NOT NULL REFERENCES event_pages (id) ON DELETE CASCADE,
    event_id          uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id           uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    confirmed_version integer,
    confirmed_at      timestamptz,
    waived_version    integer,
    waived_by         uuid REFERENCES users (id) ON DELETE SET NULL,
    waived_at         timestamptz,
    waive_reason      text        NOT NULL DEFAULT '',
    PRIMARY KEY (page_id, user_id),
    CHECK ((confirmed_version IS NULL) = (confirmed_at IS NULL)),
    CHECK ((waived_version IS NULL) = (waived_at IS NULL)),
    CHECK (confirmed_at IS NOT NULL OR waived_at IS NOT NULL)
);

CREATE INDEX event_page_confirmations_user_idx ON event_page_confirmations (event_id, user_id);

-- A big task is finished for a team when every published question that is ready for the team is solved by it: the same
-- set the board counts as Total and Solved. A big task with published questions of which none is ready for the team is
-- not finished; one with no published question has nothing to finish. The "after" links of the big tasks read it.
CREATE FUNCTION event_exercise_finished(p_team uuid, p_exercise uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT NOT EXISTS (SELECT 1 FROM event_challenges ec WHERE ec.event_exercise_id = p_exercise AND ec.published)
       OR (EXISTS (SELECT 1
                   FROM event_challenges ec
                            JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = p_team AND tc.readiness = 2
                   WHERE ec.event_exercise_id = p_exercise
                     AND ec.published)
           AND NOT EXISTS (SELECT 1
                           FROM event_challenges ec
                                    JOIN team_challenges tc ON tc.event_challenge_id = ec.id AND tc.event_team_id = p_team AND tc.readiness = 2
                                    LEFT JOIN team_challenge_solves solved ON solved.team_challenge_id = tc.id
                           WHERE ec.event_exercise_id = p_exercise
                             AND ec.published
                             AND solved.team_challenge_id IS NULL))
$$;

-- How the participant board of the event is drawn: 0 a list of big tasks, 1 tiles. A setting of the event.
ALTER TABLE event_configs
    ADD COLUMN board_view smallint NOT NULL DEFAULT 0 CHECK (board_view IN (0, 1));
