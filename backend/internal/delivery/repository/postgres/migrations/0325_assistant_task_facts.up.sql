-- The anonymous statistics of tasks outlive the event they came from. Before an event is deleted, and before the
-- retention job purges the logs the figures are made from, what each team contributed to the figures of each task is kept
-- here. Nothing in a row identifies anybody: no event, team, user, address or moment; only the task and the figures. The
-- key is random, so it tells no order, and there is no time column. The rows go with the exercise.
CREATE TABLE assistant_task_facts
(
    id                  uuid             NOT NULL PRIMARY KEY DEFAULT gen_random_uuid(),
    exercise_id         uuid             NOT NULL REFERENCES exercises (id) ON DELETE CASCADE,
    exercise_version_id uuid             NOT NULL,
    image               text             NOT NULL,
    -- Whether collection for Cyber Brain was on for the event when the row was kept; off: the row is never sent.
    collection_on       boolean          NOT NULL,
    subtasks            bigint           NOT NULL,
    attempts            bigint           NOT NULL,
    solved_subtasks     bigint           NOT NULL,
    solve_seconds       double precision NULL,
    hints               bigint           NOT NULL,
    wrong_submissions   bigint           NOT NULL,
    has_lab             boolean          NOT NULL,
    lab_ready_seconds   double precision NULL,
    lab_restarts        bigint           NOT NULL,
    lab_broken          boolean          NOT NULL,
    state_checks        jsonb            NOT NULL,
    egress_used         boolean          NULL,
    vpn_bytes           double precision NULL,
    devices_touched     double precision NULL,
    console_minutes     double precision NULL
);

CREATE INDEX assistant_task_facts_exercise ON assistant_task_facts (exercise_id);

-- The events whose facts are kept: from then on their live rows count no more. A marker goes with its event.
CREATE TABLE assistant_stats_kept_events
(
    event_id uuid NOT NULL PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE
);
