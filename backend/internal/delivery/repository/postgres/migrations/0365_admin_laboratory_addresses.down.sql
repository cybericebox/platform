UPDATE notification_in_app_templates
SET link = replace(replace(link, '{{.admin_url}}laboratory/resources/', '{{.admin_url}}resources/'), '{{.admin_url}}laboratory/requests/', '{{.admin_url}}elevations/'), updated_at = now()
WHERE link LIKE '{{.admin_url}}laboratory/%';

UPDATE in_app_notifications
SET link = replace(replace(link, '/laboratory/resources/', '/resources/'), '/laboratory/requests/', '/elevations/')
WHERE notification_type IN ('resources.change.requested', 'resources.alarm.raised', 'exercise.elevation.requested') AND link LIKE '%/laboratory/%';
