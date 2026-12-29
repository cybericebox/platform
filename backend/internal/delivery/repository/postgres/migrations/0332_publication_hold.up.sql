-- A publication by schedule waits while something required of the event is missing: publish_held_at says since when.
-- A held event is not published although publish_at has passed; it publishes itself once the flag is cleared.
ALTER TABLE events
    ADD COLUMN publish_held_at timestamptz;

-- Organiser-facing and platform-owned: in-app and email on.
INSERT INTO platform_signal_notification_defaults (signal_type, channel, enabled, audience)
VALUES ('event.publication.held', 'in_app', true, '{"kind":"signal_subject"}'::jsonb),
       ('event.publication.held', 'email', true, '{"kind":"signal_subject"}'::jsonb)
ON CONFLICT (signal_type, channel) DO NOTHING;
