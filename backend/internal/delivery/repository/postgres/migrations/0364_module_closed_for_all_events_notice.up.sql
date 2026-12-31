-- The author is told when who decides on proposals closes their module for all events.
INSERT INTO notification_in_app_templates
    (id, notification_type, status, title, body, link, icon, tone, surface,
     auto_dismiss_ms, actions, dismissible, published_at)
SELECT gen_random_uuid(), 'exercise.sharing.closed', 'published', 'Завдання закрито для всіх заходів',
       'Завдання «{{.exercise_name}}» більше не відкрите всім заходам: {{.decision_note}}', link, 'warning', 'warning', surface,
       auto_dismiss_ms, actions, dismissible, now()
FROM notification_in_app_templates
WHERE notification_type = 'exercise.proposal.returned'
  AND scope_event_id IS NULL
  AND status = 'published';
