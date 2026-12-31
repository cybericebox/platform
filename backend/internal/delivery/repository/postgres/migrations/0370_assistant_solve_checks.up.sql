-- A check of a module by solving it: an assistant_runs row with the role check (its stand, its WireGuard client, its state) and
-- one row here for each task, solved one after another on that stand. A module has at most one active check.
ALTER TABLE assistant_runs
    -- the chat that is told how the check went, and until when it is tried; null: nobody is told (any more)
    ADD COLUMN session_id   text NOT NULL DEFAULT '',
    ADD COLUMN tell_until   timestamptz,
    -- what the checked content was, to say that it has changed since
    ADD COLUMN content_hash text NOT NULL DEFAULT '';

CREATE UNIQUE INDEX assistant_runs_one_active_check ON assistant_runs (exercise_id) WHERE role = 'check' AND state IN ('starting', 'running', 'closing');
CREATE INDEX assistant_runs_checks ON assistant_runs (exercise_id, created_at DESC) WHERE role = 'check';
CREATE INDEX assistant_runs_tell ON assistant_runs (tell_until) WHERE tell_until IS NOT NULL;

CREATE TABLE assistant_run_tasks
(
    run_id           uuid        NOT NULL REFERENCES assistant_runs (id) ON DELETE CASCADE,
    position         integer     NOT NULL,
    task_id          uuid        NOT NULL,
    task_key         text        NOT NULL DEFAULT '',
    name             text        NOT NULL DEFAULT '',
    requires         text[]      NOT NULL DEFAULT '{}',
    judged_by_state  boolean     NOT NULL DEFAULT false,
    state            text        NOT NULL DEFAULT 'pending' CHECK (state IN ('pending', 'running', 'done')),
    outcome          text        NOT NULL DEFAULT '' CHECK (outcome IN ('', 'solved', 'unsolved', 'locked', 'unchecked')),
    -- why it is unchecked, or what ended an unsolved one early
    reason           text        NOT NULL DEFAULT '',
    -- the solving run: what it was asked with, where it is, whether it was removed; remade once at most
    request_id       text        NOT NULL DEFAULT '',
    solver_id        text        NOT NULL DEFAULT '',
    solver_address   text        NOT NULL DEFAULT '',
    solver_ends_at   timestamptz,
    solver_removed   boolean     NOT NULL DEFAULT false,
    remade           boolean     NOT NULL DEFAULT false,
    -- [{number, judgement, at}] of this solving run: a judgement given once is given again after a restart. No answer is kept.
    judged           jsonb       NOT NULL DEFAULT '[]'::jsonb,
    tries            integer     NOT NULL DEFAULT 0,
    steps            integer     NOT NULL DEFAULT 0,
    tokens           bigint      NOT NULL DEFAULT 0,
    -- of the solving run before this one, when it was remade
    tokens_before    bigint      NOT NULL DEFAULT 0,
    cost             double precision NOT NULL DEFAULT 0,
    expected_minutes integer     NOT NULL DEFAULT 0,
    -- the short record of the run, without the accepted answer
    report           jsonb,
    started_at       timestamptz,
    finished_at      timestamptz,
    updated_at       timestamptz NOT NULL,
    PRIMARY KEY (run_id, position)
);

CREATE INDEX assistant_run_tasks_left ON assistant_run_tasks (run_id) WHERE request_id <> '' AND NOT solver_removed;
