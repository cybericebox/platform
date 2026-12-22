-- Fair play: cases (the plan of the event redesign, "Fair play"). The engine opens a case, a person decides it; nobody is
-- accused or punished by the engine. A case holds teams and derived facts only: never an address, a network, a hash or a place.
-- The decision, with its reason, is also written to the event journal (0269).

CREATE TABLE fair_play_cases
(
    id               uuid PRIMARY KEY,
    event_id         uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    -- foreign_flag: a team sent the per-team flag of another team; rare_wrong: two teams sent the same rare wrong value on
    -- several tasks; report: opened from a report; manual: opened by a person.
    rule             text        NOT NULL CHECK (rule IN ('foreign_flag', 'rare_wrong', 'report', 'manual')),
    -- 'strong': a fact honest play cannot produce; 'check': worth a look, never a proof.
    level            text        NOT NULL CHECK (level IN ('check', 'strong')),
    -- The dedupe key within (event, rule): the teams and tasks concerned.
    case_key         text        NOT NULL CHECK (char_length(case_key) <= 200),
    -- A new fact after a decision opens a new case of the same key: sequence counts them, previous_case_id points at the one
    -- before. The earlier decision is never changed by it.
    sequence         integer     NOT NULL DEFAULT 1 CHECK (sequence >= 1),
    previous_case_id uuid REFERENCES fair_play_cases (id) ON DELETE SET NULL,
    -- 'withdrawn': a case of the engine whose facts are gone (a wrong value that more teams sent, an answer made right by a
    -- correction of the question); closed by the pass itself, without a decision and without a message.
    status           text        NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'decided', 'withdrawn')),
    opened_at        timestamptz NOT NULL,
    updated_at       timestamptz NOT NULL,
    -- 0 nothing, 1 warning, 2 answer annulled, 3 team suspended, 4 team excluded, 5 person excluded.
    outcome          smallint CHECK (outcome BETWEEN 0 AND 5),
    outcome_reason   text        NOT NULL DEFAULT '' CHECK (char_length(outcome_reason) <= 1000),
    decided_by       uuid REFERENCES users (id) ON DELETE SET NULL,
    decided_at       timestamptz,
    -- The neutral text the team gets after the decision; empty for "nothing": the team hears nothing.
    team_message     text        NOT NULL DEFAULT '' CHECK (char_length(team_message) <= 2000),
    team_notified_at timestamptz,
    UNIQUE (event_id, rule, case_key, sequence),
    CHECK ((status = 'decided') = (outcome IS NOT NULL AND decided_at IS NOT NULL))
);
CREATE INDEX fair_play_cases_event_idx ON fair_play_cases (event_id, status, updated_at DESC);

CREATE TABLE fair_play_case_teams
(
    case_id uuid NOT NULL REFERENCES fair_play_cases (id) ON DELETE CASCADE,
    team_id uuid NOT NULL REFERENCES event_teams (id) ON DELETE CASCADE,
    role    text NOT NULL CHECK (role IN ('subject', 'related')),
    PRIMARY KEY (case_id, team_id)
);
CREATE INDEX fair_play_case_teams_team_idx ON fair_play_case_teams (team_id);

-- The facts of a case: one row per fact, a payload of a fixed shape per kind (the Go model checks it).
CREATE TABLE fair_play_case_facts
(
    id      uuid PRIMARY KEY,
    case_id uuid        NOT NULL REFERENCES fair_play_cases (id) ON DELETE CASCADE,
    kind    text        NOT NULL CHECK (kind IN ('foreign_flag_sent', 'rare_wrong_shared')),
    -- What the fact is about, so a later pass tells a new fact from one a decision already covered (an attempt, a task and a value).
    fact_key text       NOT NULL CHECK (char_length(fact_key) <= 300),
    -- The task of the event (event_challenges.id) the fact is about; null when it is about none.
    challenge_id uuid,
    at      timestamptz NOT NULL,
    payload jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object')
);
CREATE INDEX fair_play_case_facts_case_idx ON fair_play_case_facts (case_id, at);

-- Where the scan of an event stands: an event is scanned again only when something changed since.
CREATE TABLE fair_play_case_scans
(
    event_id         uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
    scanned_at       timestamptz NOT NULL,
    finished_scanned boolean     NOT NULL
);

-- The decisions of a case, appended: the first decision and every revision. The case row holds the latest one; this keeps them
-- all, with what the decision annulled, so a revision can bring the answer back.
CREATE TABLE fair_play_case_decisions
(
    id                 uuid PRIMARY KEY,
    case_id            uuid        NOT NULL REFERENCES fair_play_cases (id) ON DELETE CASCADE,
    kind               text        NOT NULL CHECK (kind IN ('decision', 'revision')),
    outcome            smallint    NOT NULL CHECK (outcome BETWEEN 0 AND 5),
    reason             text        NOT NULL DEFAULT '' CHECK (char_length(reason) <= 1000),
    decided_by         uuid REFERENCES users (id) ON DELETE SET NULL,
    decided_at         timestamptz NOT NULL,
    team_message       text        NOT NULL DEFAULT '' CHECK (char_length(team_message) <= 2000),
    -- The solve the decision annulled: the team, the task and the attempts it rejected (restored by a revision).
    annul_team_id      uuid,
    annul_challenge_id uuid,
    annulled_attempts  uuid[]      NOT NULL DEFAULT '{}'
);
CREATE INDEX fair_play_case_decisions_case_idx ON fair_play_case_decisions (case_id, decided_at);
