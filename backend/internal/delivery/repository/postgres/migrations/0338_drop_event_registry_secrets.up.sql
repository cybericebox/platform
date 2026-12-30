-- Registry keys belong to the catalogue and to the person who entered them, not to an event: an event keeps no
-- registry secrets any more. Only public images and the images of the platform registry can be deployed.
DROP TABLE event_registry_secrets;

-- A start configuration read with the secret of an event goes with the secret; the rest is keyed by reference alone.
DELETE FROM external_image_configs WHERE scope <> '';

ALTER TABLE external_image_configs
    DROP CONSTRAINT external_image_configs_pkey,
    DROP COLUMN scope,
    ADD PRIMARY KEY (reference);

-- The right to edit the secrets has nothing left to guard.
DELETE FROM access_role_rights WHERE right_key = 'event.registry.edit';

-- What was said about broken secrets leads to a page that is gone.
DELETE FROM in_app_notifications WHERE notification_type LIKE 'registry.event_secret.%';
DELETE FROM notification_in_app_templates WHERE notification_type LIKE 'registry.event_secret.%';
DELETE FROM notification_email_templates WHERE notification_type LIKE 'registry.event_secret.%';
DELETE FROM notification_settings WHERE notification_type LIKE 'registry.event_secret.%';
DELETE FROM notification_user_settings WHERE notification_type LIKE 'registry.event_secret.%';
