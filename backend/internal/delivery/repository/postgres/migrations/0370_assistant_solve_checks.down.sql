DROP TABLE assistant_run_tasks;
DELETE FROM assistant_runs WHERE role = 'check';
DROP INDEX assistant_runs_tell;
DROP INDEX assistant_runs_checks;
DROP INDEX assistant_runs_one_active_check;
ALTER TABLE assistant_runs
    DROP COLUMN content_hash,
    DROP COLUMN tell_until,
    DROP COLUMN session_id;
