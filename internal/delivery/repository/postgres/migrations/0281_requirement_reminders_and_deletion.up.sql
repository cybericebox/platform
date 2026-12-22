-- Requirements, step 5: reminders and the deletion of a rule.
-- remind: the organiser asked for the automatic reminders of this requirement (one before the deadline, one when it is overdue).
-- deleted_at: the rule is gone; deliveries without an answer are withdrawn, answered ones stay readable and hold nothing.
ALTER TABLE event_form_assignments
    ADD COLUMN remind     boolean NOT NULL DEFAULT false,
    ADD COLUMN deleted_at timestamptz;

-- near_reminded_at / overdue_reminded_at: the automatic reminders, once each per delivery.
-- reminded_at: the last reminder an organiser sent by hand (rate limited).
ALTER TABLE event_form_deliveries
    ADD COLUMN near_reminded_at    timestamptz,
    ADD COLUMN overdue_reminded_at timestamptz,
    ADD COLUMN reminded_at         timestamptz;
