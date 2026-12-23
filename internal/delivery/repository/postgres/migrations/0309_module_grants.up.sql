-- Roles given on one module, the names of roles, and the journal of the access changes made through them.

CREATE TABLE module_access_grants
(
    id           uuid PRIMARY KEY     DEFAULT gen_random_uuid(),
    exercise_id  uuid        NOT NULL REFERENCES exercises (id) ON DELETE CASCADE,
    subject_type text        NOT NULL DEFAULT 'user' CHECK (subject_type IN ('user', 'group')),
    subject_id   uuid        NOT NULL,
    role_key     text        NOT NULL REFERENCES access_roles (key),
    granted_by   uuid REFERENCES users (id) ON DELETE SET NULL,
    granted_at   timestamptz NOT NULL DEFAULT now(),
    expires_at   timestamptz,
    reason       text        NOT NULL DEFAULT '',
    UNIQUE (exercise_id, subject_type, subject_id, role_key)
);

CREATE INDEX module_access_grants_subject_idx ON module_access_grants (subject_id);
CREATE INDEX module_access_grants_role_idx ON module_access_grants (role_key);

CREATE TRIGGER module_access_grants_subject_exists
    BEFORE INSERT OR UPDATE OF subject_type, subject_id
    ON module_access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_grant_subject_exists();

CREATE TRIGGER module_access_grants_role_scope
    BEFORE INSERT OR UPDATE OF role_key
    ON module_access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_grant_role_scope();

CREATE TRIGGER module_access_grants_bump_version
    AFTER INSERT OR UPDATE OR DELETE
    ON module_access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_bump_version();

CREATE OR REPLACE FUNCTION access_subject_deleted() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    DELETE FROM access_grants WHERE subject_type = TG_ARGV[0] AND subject_id = OLD.id;
    DELETE FROM event_access_grants WHERE subject_type = TG_ARGV[0] AND subject_id = OLD.id;
    DELETE FROM module_access_grants WHERE subject_type = TG_ARGV[0] AND subject_id = OLD.id;
    RETURN NULL;
END
$$;

-- A member joins or leaves, or a group is archived: the grants on modules count too.
CREATE OR REPLACE FUNCTION access_bump_role_holders(p_roles text[]) RETURNS void
    LANGUAGE plpgsql AS
$$
BEGIN
    UPDATE users
    SET access_version = access_version + 1
    WHERE id IN (WITH held AS (SELECT subject_type, subject_id FROM access_grants WHERE role_key = ANY (p_roles)
                               UNION ALL
                               SELECT subject_type, subject_id FROM event_access_grants WHERE role_key = ANY (p_roles)
                               UNION ALL
                               SELECT subject_type, subject_id FROM module_access_grants WHERE role_key = ANY (p_roles))
                 SELECT subject_id FROM held WHERE subject_type = 'user'
                 UNION
                 SELECT m.user_id
                 FROM held
                          JOIN access_group_members m ON m.group_id = held.subject_id
                 WHERE held.subject_type = 'group');
END
$$;

-- Role names are unique among the roles of one kind (of one event, for the roles of an event).
CREATE UNIQUE INDEX access_roles_name_idx
    ON access_roles (COALESCE(event_id, '00000000-0000-0000-0000-000000000000'), kind, lower(btrim(name)));

ALTER TABLE access_grant_log
    DROP CONSTRAINT access_grant_log_action_check,
    ADD CONSTRAINT access_grant_log_action_check CHECK (action IN ('grant', 'revoke', 'group.create', 'group.update',
                                                                   'group.archive', 'member.add', 'member.remove',
                                                                   'update', 'invite', 'invite.withdraw',
                                                                   'role.create', 'role.update', 'role.delete')),
    DROP CONSTRAINT access_grant_log_scope_type_check,
    ADD CONSTRAINT access_grant_log_scope_type_check CHECK (scope_type IN ('platform', 'event', 'module')),
    ADD COLUMN module_id uuid,
    ALTER COLUMN subject_id DROP NOT NULL;
