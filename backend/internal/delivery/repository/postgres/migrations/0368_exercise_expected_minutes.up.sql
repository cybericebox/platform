-- The author's estimate of how long a module takes, in minutes (0: none). The length of a run is computed from it
-- (exerciseModel.RunLimit); events do not read it.
ALTER TABLE exercise_versions
    ADD COLUMN expected_minutes integer NOT NULL DEFAULT 0 CHECK (expected_minutes BETWEEN 0 AND 480);
