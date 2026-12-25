ALTER TABLE notification_in_app_templates
    DROP COLUMN title_en,
    DROP COLUMN body_en;

ALTER TABLE in_app_notifications
    DROP COLUMN title_en,
    DROP COLUMN body_en;
