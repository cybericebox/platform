DELETE FROM access_grant_log WHERE subject_id IS NULL OR scope_type = 'module' OR action LIKE 'role.%';
ALTER TABLE access_grant_log
    ALTER COLUMN subject_id SET NOT NULL,
    DROP COLUMN module_id,
    DROP CONSTRAINT access_grant_log_scope_type_check,
    ADD CONSTRAINT access_grant_log_scope_type_check CHECK (scope_type IN ('platform', 'event')),
    DROP CONSTRAINT access_grant_log_action_check,
    ADD CONSTRAINT access_grant_log_action_check CHECK (action IN ('grant', 'revoke', 'group.create', 'group.update',
                                                                   'group.archive', 'member.add', 'member.remove',
                                                                   'update', 'invite', 'invite.withdraw'));
DROP INDEX access_roles_name_idx;
CREATE OR REPLACE FUNCTION access_bump_role_holders(p_roles text[]) RETURNS void
    LANGUAGE plpgsql AS
$$
BEGIN
    UPDATE users
    SET access_version = access_version + 1
    WHERE id IN (WITH held AS (SELECT subject_type, subject_id FROM access_grants WHERE role_key = ANY (p_roles)
                               UNION ALL
                               SELECT subject_type, subject_id FROM event_access_grants WHERE role_key = ANY (p_roles))
                 SELECT subject_id FROM held WHERE subject_type = 'user'
                 UNION
                 SELECT m.user_id
                 FROM held
                          JOIN access_group_members m ON m.group_id = held.subject_id
                 WHERE held.subject_type = 'group');
END
$$;
CREATE OR REPLACE FUNCTION access_subject_deleted() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    DELETE FROM access_grants WHERE subject_type = TG_ARGV[0] AND subject_id = OLD.id;
    DELETE FROM event_access_grants WHERE subject_type = TG_ARGV[0] AND subject_id = OLD.id;
    RETURN NULL;
END
$$;
DROP TABLE module_access_grants;
