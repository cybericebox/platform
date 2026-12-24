-- The names of the objects an entry acted on, as they were at that moment: a deleted object keeps its name in the
-- journal. No name of a person is stored; those are read from users when the journal is shown.
ALTER TABLE admin_audit_log
    ADD COLUMN target_names jsonb NOT NULL DEFAULT '[]';
