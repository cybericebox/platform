-- The bell in both languages: title and body stay Ukrainian, the *_en columns hold the English copy.
-- Empty means "no English text": the client then shows the Ukrainian one.
ALTER TABLE in_app_notifications
    ADD COLUMN title_en text NOT NULL DEFAULT '',
    ADD COLUMN body_en  text NOT NULL DEFAULT '';

ALTER TABLE notification_in_app_templates
    ADD COLUMN title_en text NOT NULL DEFAULT '',
    ADD COLUMN body_en  text NOT NULL DEFAULT '';
