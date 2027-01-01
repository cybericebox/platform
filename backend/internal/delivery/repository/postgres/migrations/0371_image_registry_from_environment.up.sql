-- The platform image registry is set by the environment of the server. The stored settings go together with their sealed
-- keys; the images themselves (platform_images, the references in the modules) stay as they are.
DROP TABLE image_registry_settings;

-- What is kept is the last result of checking each key: reason codes and times, never a key. registry names the repository
-- the results belong to, so the results of another one are not shown.
CREATE TABLE image_registry_checks (
    id         boolean PRIMARY KEY DEFAULT true CHECK (id),
    registry   text    NOT NULL,
    push_check jsonb   NOT NULL DEFAULT '{}',
    pull_check jsonb   NOT NULL DEFAULT '{}'
);

-- The re-encryption of these columns is over with them: an unfinished row would be reported for ever.
DELETE FROM key_rotation_progress
WHERE source IN ('image_registry_settings.push_token_ciphertext', 'image_registry_settings.pull_token_ciphertext');

-- The notice about a key that does not work sent people to a form that is gone. A template still at its default text is
-- dropped, and the server creates the new default when it starts; a template somebody edited stays.
DELETE FROM notification_in_app_templates
WHERE notification_type IN ('registry.push_token.broken', 'registry.pull_token.broken')
  AND md5(body) IN ('6abb84df8f9e832bc52540a0bca897ca', '9f21c7d5195a292cc80def2513126fa4');
