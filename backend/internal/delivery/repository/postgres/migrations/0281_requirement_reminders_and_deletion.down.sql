ALTER TABLE event_form_deliveries
    DROP COLUMN reminded_at,
    DROP COLUMN overdue_reminded_at,
    DROP COLUMN near_reminded_at;

-- A deleted rule does not come back to hold anybody: what was unfinished under it goes, and it stays switched off.
DELETE FROM event_form_deliveries
WHERE completed_at IS NULL
  AND assignment_id IN (SELECT id FROM event_form_assignments WHERE deleted_at IS NOT NULL);
UPDATE event_form_assignments SET enabled = false WHERE deleted_at IS NOT NULL;

ALTER TABLE event_form_assignments
    DROP COLUMN deleted_at,
    DROP COLUMN remind;
