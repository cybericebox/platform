-- The one switch of hints is on the tasks: an event that hid them for every task in the settings keeps them hidden
-- on each task, and the setting goes away.
UPDATE event_challenges ec
SET hints_enabled = false
FROM event_exercises ee
JOIN event_configs c ON c.event_id = ee.event_id
WHERE ee.id = ec.event_exercise_id
  AND c.hints_disabled;

ALTER TABLE event_configs
    DROP COLUMN hints_disabled;

-- Tasks still hidden at the start: what the organisers were told for which start, and the hidden set they declared
-- intended.
CREATE TABLE event_hidden_task_states
(
    event_id      uuid PRIMARY KEY REFERENCES events (id) ON DELETE CASCADE,
    day_sent_for   timestamptz,
    hour_sent_for  timestamptz,
    start_sent_for timestamptz,
    intended_ids   uuid[] NOT NULL DEFAULT '{}'
);

-- event.tasks.hidden is organiser-facing and platform-owned: in-app and email on.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
VALUES ('event.tasks.hidden', 'in_app', true, '{"kind":"signal_subject"}'::jsonb),
       ('event.tasks.hidden', 'email', true, '{"kind":"signal_subject"}'::jsonb)
ON CONFLICT (signal_type, channel) DO NOTHING;
