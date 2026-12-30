-- The notice of an accepted invitation is sent only to who an organiser added or accepted for, so it says that. Source
-- of truth of the text: internal/model/notification/inappdefaults.
UPDATE notification_in_app_templates
SET title    = 'Вас додали до заходу',
    body     = 'Ви учасник заходу «{{.event_name}}».',
    title_en = 'You were added to an event',
    body_en  = 'You take part in «{{.event_name}}».',
    updated_at = now()
WHERE notification_type = 'participant.invitation.accepted'
  AND scope_event_id IS NULL
  AND updated_by_user_id IS NULL;
