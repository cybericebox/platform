-- The message about a new team size goes to one person (the signal subject: the captain): the bell and the letter are on
-- by default.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
SELECT 'participant.team.size_changed', c.channel, true, '{"kind":"signal_subject"}'::jsonb
FROM (VALUES ('email'), ('in_app')) AS c(channel)
ON CONFLICT (signal_type, channel) DO NOTHING;
