UPDATE platform_signal_notification_defaults
SET enabled = false
WHERE signal_type = 'participant.invitation.accepted'
  AND channel = 'in_app';

UPDATE notification_in_app_templates
SET title    = 'Запрошення прийнято',
    body     = 'Ви прийняли запрошення до заходу «{{.event_name}}».',
    title_en = 'Invitation accepted',
    body_en  = 'You accepted the invitation to «{{.event_name}}».',
    updated_at = now()
WHERE notification_type = 'participant.invitation.accepted'
  AND scope_event_id IS NULL
  AND updated_by_user_id IS NULL;
