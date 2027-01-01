-- The settings table comes back empty: the dropped keys are not restored.
DROP TABLE image_registry_checks;

CREATE TABLE image_registry_settings (
    id                    boolean     PRIMARY KEY DEFAULT true CHECK (id),
    provider              text        NOT NULL,
    account               text        NOT NULL,
    repository            text        NOT NULL,
    push_token_ciphertext text        NOT NULL,
    pull_token_ciphertext text        NOT NULL DEFAULT '',
    updated_at            timestamptz NOT NULL,
    push_check            jsonb       NOT NULL DEFAULT '{}',
    pull_check            jsonb       NOT NULL DEFAULT '{}'
);
