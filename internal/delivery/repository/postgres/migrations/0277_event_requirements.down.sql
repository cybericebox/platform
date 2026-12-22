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
