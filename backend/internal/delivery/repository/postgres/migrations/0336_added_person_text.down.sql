UPDATE notification_in_app_templates
SET title    = 'Участь підтверджено',
    body     = 'Вашу участь у заході «{{.event_name}}» підтверджено.',
    title_en = 'Participation confirmed',
    body_en  = 'Your participation in «{{.event_name}}» is confirmed.',
    updated_at = now()
WHERE notification_type = 'participant.invitation.accepted'
  AND scope_event_id IS NULL
  AND updated_by_user_id IS NULL;
