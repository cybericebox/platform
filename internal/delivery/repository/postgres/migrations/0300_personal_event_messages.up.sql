-- The messages of the jury and the reminders of a requirement had no platform default, so the planner found nobody to
-- tell. Each is addressed to one person (the signal subject): the bell and the letter are on by default.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
SELECT s.signal_type, c.channel, true, '{"kind":"signal_subject"}'::jsonb
FROM (VALUES ('participant.fair_play.decision'), ('participant.fair_play.answer'), ('participant.requirement.reminder'),
             ('participant.requirement.deadline_near'), ('participant.requirement.overdue')) AS s(signal_type)
CROSS JOIN (VALUES ('email'), ('in_app')) AS c(channel)
ON CONFLICT (signal_type, channel) DO NOTHING;
