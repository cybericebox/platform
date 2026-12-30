-- The tables come back empty: the dropped secrets and their notifications are not restored.
CREATE TABLE event_registry_secrets (
    id                uuid        PRIMARY KEY,
    event_id          uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    host              text        NOT NULL,
    repository_prefix text        NOT NULL DEFAULT '',
    username          text        NOT NULL,
    token_ciphertext  text        NOT NULL,
    created_at        timestamptz NOT NULL,
    updated_at        timestamptz NOT NULL,
    credential_check  jsonb       NOT NULL DEFAULT '{}',
    UNIQUE (event_id, host, repository_prefix)
);

ALTER TABLE external_image_configs
    DROP CONSTRAINT external_image_configs_pkey,
    ADD COLUMN scope text NOT NULL DEFAULT '',
    ADD PRIMARY KEY (reference, scope);

INSERT INTO access_role_rights (role_key, right_key)
SELECT r.key, 'event.registry.edit'
FROM access_roles r
WHERE r.key IN ('admin', 'event_owner', 'event_manager', 'event_moderator')
ON CONFLICT DO NOTHING;
