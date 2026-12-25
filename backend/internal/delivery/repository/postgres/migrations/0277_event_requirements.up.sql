-- Requirements, step 1 (platform/specs/event-requirements.md): a delivery has a state, and an organizer may check it.
--
-- completed_at keeps its meaning: the delivery no longer holds anything back. It is set when the state is accepted, waived
-- or declined (a valid refusal, for a confirmation); a submitted answer that waits for the organizer, or one that was
-- returned, still holds.

ALTER TABLE event_form_assignments
    ADD COLUMN review text NOT NULL DEFAULT 'auto' CHECK (review IN ('auto', 'organiser')),
    -- A deadline, and what follows it: only a mark (overdue), or the gates start to hold at the deadline (not before).
    ADD COLUMN deadline_at timestamptz,
    ADD COLUMN after_deadline text NOT NULL DEFAULT 'mark' CHECK (after_deadline IN ('mark', 'block')),
    -- A requirement added to a running event does not block until the organizer switches it on (it sees the count first).
    -- The rows that exist block as they did.
    ADD COLUMN blocks_enabled boolean NOT NULL DEFAULT true,
    ADD CONSTRAINT event_form_assignments_block_needs_deadline_check CHECK (after_deadline <> 'block' OR deadline_at IS NOT NULL);

ALTER TABLE event_form_deliveries
    ADD COLUMN state         text NOT NULL DEFAULT 'pending'
        CHECK (state IN ('pending', 'submitted', 'accepted', 'returned', 'waived', 'declined')),
    ADD COLUMN submitted_at  timestamptz,
    ADD COLUMN reviewed_by   uuid REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN reviewed_at   timestamptz,
    ADD COLUMN return_reason text,
    ADD COLUMN waived_by     uuid REFERENCES users (id) ON DELETE SET NULL,
    ADD COLUMN waived_at     timestamptz,
    ADD COLUMN waive_reason  text;

-- What was done before the states existed: a completed delivery was accepted at once.
UPDATE event_form_deliveries
SET state        = 'accepted',
    submitted_at = completed_at
WHERE completed_at IS NOT NULL;

ALTER TABLE event_form_deliveries
    ADD CONSTRAINT event_form_deliveries_state_done_check
        CHECK ((completed_at IS NOT NULL) = (state IN ('accepted', 'waived', 'declined'))),
    ADD CONSTRAINT event_form_deliveries_return_reason_check
        CHECK (state <> 'returned' OR (return_reason IS NOT NULL AND return_reason <> '')),
    ADD CONSTRAINT event_form_deliveries_waive_reason_check
        CHECK (state <> 'waived' OR (waive_reason IS NOT NULL AND waive_reason <> ''));

-- The organizer's list: what waits for a check.
CREATE INDEX event_form_deliveries_review_idx
    ON event_form_deliveries (form_version_id, submitted_at)
    WHERE state = 'submitted';

-- The keys of the sensitive questions of a form document (a field block with "sensitive": true). The retention job removes
-- the answers to them 30 days after the event, and the staff without the personal-data key never see them.
CREATE FUNCTION event_sensitive_keys(p_document jsonb) RETURNS text[]
    LANGUAGE sql
    IMMUTABLE
AS
$$
SELECT COALESCE(array_agg(block ->> 'key'), ARRAY[]::text[])
FROM jsonb_array_elements(COALESCE(p_document -> 'blocks', '[]'::jsonb)) AS block
WHERE block ->> 'type' = 'field'
  AND COALESCE((block ->> 'sensitive')::boolean, false)
  AND block ->> 'key' IS NOT NULL
$$;

-- A file question of a form that is delivered to the person (scope "form") belongs to that form: the retention job knows which
-- sensitive keys to look for, and a person's files of another form are not released with it.
ALTER TABLE event_answer_files
    DROP CONSTRAINT IF EXISTS event_answer_files_scope_check,
    ADD COLUMN form_id uuid REFERENCES event_forms (id) ON DELETE CASCADE,
    ADD CONSTRAINT event_answer_files_scope_check CHECK (scope IN ('participant', 'team', 'form')),
    ADD CONSTRAINT event_answer_files_form_check CHECK ((scope = 'form') = (form_id IS NOT NULL));

-- The keys of the questions that were sensitive in ANY version of a form: a question marked in a later version keeps the
-- answers given to it in an earlier one under the same rules.
CREATE FUNCTION event_form_sensitive_keys(p_form_id uuid) RETURNS text[]
    LANGUAGE sql
    STABLE
AS
$$
SELECT COALESCE(array_agg(DISTINCT key), ARRAY[]::text[])
FROM event_form_versions v,
     LATERAL unnest(event_sensitive_keys(v.document)) AS key
WHERE v.form_id = p_form_id
$$;

-- A requirement of a team as a whole: every member has a delivery, and an answer or a decision on one of them is the answer or
-- the decision of the team (the other deliveries of the same team follow it, see the use case). answered_by is who answered.
ALTER TABLE event_form_assignments
    ADD COLUMN subject text NOT NULL DEFAULT 'person' CHECK (subject IN ('person', 'team'));
ALTER TABLE event_form_deliveries
    ADD COLUMN answered_by uuid REFERENCES users (id) ON DELETE SET NULL;

-- The requirement made when an application is approved.
ALTER TABLE event_form_assignments
    DROP CONSTRAINT IF EXISTS event_form_assignments_trigger_check,
    ADD CONSTRAINT event_form_assignments_trigger_check
        CHECK (trigger IN ('registration_open_completed', 'registration_approval_submitted', 'after_approval', 'event_finished', 'at_time', 'manual'));
