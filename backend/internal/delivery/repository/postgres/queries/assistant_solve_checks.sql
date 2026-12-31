-- name: CreateSolveCheckTask :exec
INSERT INTO assistant_run_tasks (run_id, position, task_id, task_key, name, requires, judged_by_state, state, outcome, reason, updated_at)
VALUES (sqlc.arg(run_id), sqlc.arg(position), sqlc.arg(task_id), sqlc.arg(task_key), sqlc.arg(name), sqlc.arg(requires)::text[], sqlc.arg(judged_by_state), sqlc.arg(state),
        sqlc.arg(outcome), sqlc.arg(reason), sqlc.arg(now)::timestamptz);

-- name: DescribeSolveCheck :exec
-- What a check knows beside an ordinary run: the chat to tell and the content it was made of.
UPDATE assistant_runs
SET session_id   = sqlc.arg(session_id),
    content_hash = sqlc.arg(content_hash)
WHERE id = sqlc.arg(id);

-- name: ListSolveCheckTasks :many
SELECT *
FROM assistant_run_tasks
WHERE run_id = sqlc.arg(run_id)
ORDER BY position;

-- name: SaveSolveCheckTask :exec
-- What the driver of the check knows of a task. Whether the solving run is removed, and what it cost, has its own query.
UPDATE assistant_run_tasks
SET state            = sqlc.arg(state),
    outcome          = sqlc.arg(outcome),
    reason           = sqlc.arg(reason),
    remade           = sqlc.arg(remade),
    judged           = sqlc.arg(judged)::jsonb,
    tries            = sqlc.arg(tries),
    steps            = sqlc.arg(steps),
    tokens           = GREATEST(tokens, sqlc.arg(tokens)),
    tokens_before    = sqlc.arg(tokens_before),
    expected_minutes = sqlc.arg(expected_minutes),
    report           = sqlc.narg(report)::jsonb,
    started_at       = sqlc.narg(started_at)::timestamptz,
    finished_at      = sqlc.narg(finished_at)::timestamptz,
    updated_at       = sqlc.arg(now)::timestamptz
WHERE run_id = sqlc.arg(run_id)
  AND position = sqlc.arg(position);

-- name: SetSolveCheckSolver :execrows
-- The solving run of a task: asked for (no id yet), then made. Only while the check goes on.
UPDATE assistant_run_tasks t
SET request_id     = sqlc.arg(request_id),
    solver_id      = sqlc.arg(solver_id),
    solver_address = sqlc.arg(solver_address),
    solver_ends_at = sqlc.narg(solver_ends_at)::timestamptz,
    solver_removed = false,
    updated_at     = sqlc.arg(now)::timestamptz
FROM assistant_runs r
WHERE t.run_id = sqlc.arg(run_id)
  AND t.position = sqlc.arg(position)
  AND r.id = t.run_id
  AND (r.state = 'running' OR sqlc.arg(solver_id)::text <> '');

-- name: SetSolveCheckSolverRemoved :exec
-- The solving run is gone; what it used is added to what an earlier one of the task did.
UPDATE assistant_run_tasks
SET solver_removed = true,
    tokens         = GREATEST(tokens, tokens_before + sqlc.arg(tokens)::bigint),
    cost           = cost + sqlc.arg(cost),
    updated_at     = sqlc.arg(now)::timestamptz
WHERE run_id = sqlc.arg(run_id)
  AND position = sqlc.arg(position)
  AND request_id = sqlc.arg(request_id)
  AND NOT solver_removed;

-- name: SetSolveCheckClient :execrows
-- The WireGuard client of the task that is solved now ('' when it is revoked), recorded before it is made.
UPDATE assistant_runs
SET access_client = sqlc.arg(access_client),
    updated_at    = sqlc.arg(now)::timestamptz
WHERE id = sqlc.arg(id)
  AND (state = 'running' OR sqlc.arg(access_client)::text = '');

-- name: GetLatestSolveCheck :one
SELECT *
FROM assistant_runs
WHERE exercise_id = sqlc.arg(exercise_id)
  AND role = 'check'
ORDER BY created_at DESC
LIMIT 1;

-- name: ListSolveChecksWithSolvers :many
-- The checks that are over and still have a solving run to remove.
SELECT DISTINCT r.id
FROM assistant_run_tasks t
JOIN assistant_runs r ON r.id = t.run_id
WHERE t.request_id <> ''
  AND NOT t.solver_removed
  AND r.state IN ('finished', 'failed', 'stopped')
LIMIT sqlc.arg(max_rows);

-- name: SetSolveCheckTell :exec
-- Until when the chat of the check is told how it went; null when it was told or nobody waits.
UPDATE assistant_runs
SET tell_until = sqlc.narg(tell_until)::timestamptz
WHERE id = sqlc.arg(id);

-- name: ListSolveChecksToTell :many
SELECT *
FROM assistant_runs
WHERE tell_until IS NOT NULL
  AND state IN ('finished', 'failed', 'stopped')
ORDER BY tell_until
LIMIT sqlc.arg(max_rows);

-- name: ListIdleSolveCheckLabs :many
-- The live test labs of checks that are over: a teardown that was cut short.
SELECT d.id AS deploy_id, d.created_by AS actor_id
FROM exercise_test_deployments d
WHERE d.expires_at > sqlc.arg(now)::timestamptz
  AND EXISTS (SELECT 1 FROM assistant_runs r WHERE r.deploy_id = d.id AND r.actor_id = d.created_by AND r.role = 'check')
  AND NOT EXISTS (SELECT 1 FROM assistant_runs a WHERE a.deploy_id = d.id AND a.state IN ('starting', 'running', 'closing'))
ORDER BY d.expires_at, d.id
LIMIT sqlc.arg(max_rows);

-- name: GetSolveCheckStamp :one
-- Moves whenever a check the person started moves.
SELECT COALESCE(max(GREATEST(r.updated_at, t.updated_at)), 'epoch'::timestamptz)::timestamptz AS stamp
FROM assistant_runs r
LEFT JOIN assistant_run_tasks t ON t.run_id = r.id
WHERE r.actor_id = sqlc.arg(actor_id)
  AND r.role = 'check'
  AND r.created_at > sqlc.arg(since)::timestamptz;
