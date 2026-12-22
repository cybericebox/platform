DELETE FROM event_form_assignments WHERE trigger = 'after_approval';
ALTER TABLE event_form_assignments
    DROP CONSTRAINT IF EXISTS event_form_assignments_trigger_check,
    ADD CONSTRAINT event_form_assignments_trigger_check
        CHECK (trigger IN ('registration_open_completed', 'registration_approval_submitted', 'event_finished', 'at_time', 'manual')),
    DROP COLUMN IF EXISTS subject;
ALTER TABLE event_form_deliveries DROP COLUMN IF EXISTS answered_by;

DROP FUNCTION IF EXISTS event_form_sensitive_keys(uuid);

-- Files of delivered forms have no place before this migration: they go (their references too; media GC reclaims the blobs).
DELETE FROM file_references r
WHERE r.ref_type = 'event_answer_file'
  AND r.ref_id IN (SELECT file_id FROM event_answer_files WHERE scope = 'form');
DELETE FROM event_answer_files WHERE scope = 'form';
ALTER TABLE event_answer_files
    DROP CONSTRAINT IF EXISTS event_answer_files_form_check,
    DROP CONSTRAINT IF EXISTS event_answer_files_scope_check,
    DROP COLUMN IF EXISTS form_id,
    ADD CONSTRAINT event_answer_files_scope_check CHECK (scope IN ('participant', 'team'));

DROP FUNCTION IF EXISTS event_sensitive_keys(jsonb);

DROP INDEX IF EXISTS event_form_deliveries_review_idx;

ALTER TABLE event_form_deliveries
    DROP CONSTRAINT IF EXISTS event_form_deliveries_waive_reason_check,
    DROP CONSTRAINT IF EXISTS event_form_deliveries_return_reason_check,
    DROP CONSTRAINT IF EXISTS event_form_deliveries_state_done_check,
    DROP COLUMN IF EXISTS waive_reason,
    DROP COLUMN IF EXISTS waived_at,
    DROP COLUMN IF EXISTS waived_by,
    DROP COLUMN IF EXISTS return_reason,
    DROP COLUMN IF EXISTS reviewed_at,
    DROP COLUMN IF EXISTS reviewed_by,
    DROP COLUMN IF EXISTS submitted_at,
    DROP COLUMN IF EXISTS state;

ALTER TABLE event_form_assignments
    DROP CONSTRAINT IF EXISTS event_form_assignments_block_needs_deadline_check,
    DROP COLUMN IF EXISTS blocks_enabled,
    DROP COLUMN IF EXISTS after_deadline,
    DROP COLUMN IF EXISTS deadline_at,
    DROP COLUMN IF EXISTS review;
