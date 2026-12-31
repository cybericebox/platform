-- The last answer the person of a test run put in for each task, with whether it was right: {task id: {value | options |
-- matches, correct}}. Only its owner reads it; it goes with the run.
ALTER TABLE exercise_test_deployments
    ADD COLUMN answers jsonb NOT NULL DEFAULT '{}'::jsonb;
