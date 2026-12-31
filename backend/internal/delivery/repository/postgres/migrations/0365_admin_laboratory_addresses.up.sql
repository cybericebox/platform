-- The admin site moved its laboratory pages under /laboratory/: the links of the resource requests follow.
UPDATE notification_in_app_templates
SET link = replace(replace(link, '{{.admin_url}}resources/', '{{.admin_url}}laboratory/resources/'), '{{.admin_url}}elevations/', '{{.admin_url}}laboratory/requests/'), updated_at = now()
WHERE link LIKE '{{.admin_url}}resources/%' OR link LIKE '{{.admin_url}}elevations/%';

-- What was already delivered keeps its rendered link; there are no redirects from the old addresses.
UPDATE in_app_notifications
SET link = replace(link, '/resources/', '/laboratory/resources/')
WHERE notification_type IN ('resources.change.requested', 'resources.alarm.raised') AND link LIKE '%/resources/%' AND link NOT LIKE '%/laboratory/resources/%';

UPDATE in_app_notifications
SET link = replace(link, '/elevations/', '/laboratory/requests/')
WHERE notification_type = 'exercise.elevation.requested' AND link LIKE '%/elevations/%' AND link NOT LIKE '%/laboratory/requests/%';
