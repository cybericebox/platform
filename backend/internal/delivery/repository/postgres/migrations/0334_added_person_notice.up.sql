-- An organiser adds a person at once when the registration is closed: the person accepted nothing, so the inbox notice
-- of an accepted invitation says only that the participation is confirmed, and it is switched on (in the site only, no
-- letter). Source of truth of the text: internal/model/notification/inappdefaults.
UPDATE notification_in_app_templates
SET title    = 'Участь підтверджено',
    body     = 'Вашу участь у заході «{{.event_name}}» підтверджено.',
    title_en = 'Participation confirmed',
    body_en  = 'Your participation in «{{.event_name}}» is confirmed.',
    updated_at = now()
WHERE notification_type = 'participant.invitation.accepted'
  AND scope_event_id IS NULL
  AND updated_by_user_id IS NULL;

UPDATE platform_signal_notification_defaults
SET enabled = true
WHERE signal_type = 'participant.invitation.accepted'
  AND channel = 'in_app';
