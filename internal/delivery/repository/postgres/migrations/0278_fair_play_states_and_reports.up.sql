-- Fair play, step 2: the standing of a team after a decision, the person an outcome concerns, and the reports of participants.

-- A team the jury suspended cannot answer or open hints (its machines stay); a team it excluded is out of the rating and its answers
-- are not taken (it can still read the tasks). An excluded team is also hidden: every read that leaves hidden teams out leaves it
-- out, and hidden_before_exclusion brings the flag back when the decision is revised.
ALTER TABLE event_teams
    ADD COLUMN suspended_at           timestamptz,
    ADD COLUMN excluded_at            timestamptz,
    ADD COLUMN hidden_before_exclusion boolean;

-- What a decision of the jury acted on, so a revision can undo it: the team, the person and what the person left (the seat in the team).
ALTER TABLE fair_play_case_decisions
    ADD COLUMN target_team_id uuid,
    ADD COLUMN target_user_id uuid,
    ADD COLUMN restore        jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(restore) = 'object'),
    -- The teams the decision is told to (once, with the decision): the teams it acted on or, for a warning, the teams of the case.
    ADD COLUMN notify_team_ids uuid[] NOT NULL DEFAULT '{}';

-- "Повідомити про проблему": one form for a problem (to the organisers) and an appeal against a decision (to the jury). The platform
-- attaches the team, the task and the state of the machines; one answer, no conversation.
CREATE TABLE fair_play_reports
(
    id              uuid PRIMARY KEY,
    event_id        uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    team_id         uuid        NOT NULL REFERENCES event_teams (id) ON DELETE CASCADE,
    author_id       uuid REFERENCES users (id) ON DELETE SET NULL,
    kind            text        NOT NULL CHECK (kind IN ('problem', 'appeal')),
    challenge_id    uuid,
    -- An appeal points at the case whose decision it is against.
    case_id         uuid REFERENCES fair_play_cases (id) ON DELETE SET NULL,
    body            text        NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
    -- What the platform attached when the report was sent: the task and the state of the machines of the team; no address.
    context         jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(context) = 'object'),
    status          text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'answered')),
    answer          text        NOT NULL DEFAULT '' CHECK (char_length(answer) <= 2000),
    answered_by     uuid REFERENCES users (id) ON DELETE SET NULL,
    answered_at     timestamptz,
    -- The case a person opened from the report ("Відкрити випадок"); a report never opens one by itself.
    opened_case_id  uuid REFERENCES fair_play_cases (id) ON DELETE SET NULL,
    team_notified_at timestamptz,
    created_at      timestamptz NOT NULL,
    CHECK ((status = 'answered') = (answered_at IS NOT NULL)),
    CHECK ((kind = 'appeal') = (case_id IS NOT NULL))
);
CREATE INDEX fair_play_reports_event_idx ON fair_play_reports (event_id, status, created_at DESC);
CREATE INDEX fair_play_reports_team_idx ON fair_play_reports (team_id, status);

-- A case a person opens from a report carries one fact: the report.
ALTER TABLE fair_play_case_facts DROP CONSTRAINT fair_play_case_facts_kind_check;
ALTER TABLE fair_play_case_facts ADD CONSTRAINT fair_play_case_facts_kind_check CHECK (kind IN ('foreign_flag_sent', 'rare_wrong_shared', 'report_filed'));
