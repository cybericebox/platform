-- A change of a role says what it did: the name the role had then and the rights it gained and lost. The name stays when
-- the role is deleted, so the journal still reads.
ALTER TABLE access_grant_log
    ADD COLUMN role_name      text   NOT NULL DEFAULT '',
    ADD COLUMN added_rights   text[] NOT NULL DEFAULT '{}',
    ADD COLUMN removed_rights text[] NOT NULL DEFAULT '{}';
