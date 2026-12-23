-- Roles of the access model as data: a role is a named set of rights (the rights themselves are fixed in the code,
-- internal/authz/rights). The grant tables of 0258 and 0271 keep naming a role by its key, now a foreign key. The
-- ready-made roles are written once, here; after that only the database says what they hold, so a right added later
-- is added to them by the migration of its own change. The role of full access stores no rights: it holds every one.

CREATE TABLE access_roles
(
    key         text PRIMARY KEY CHECK (key ~ '^[a-z0-9_]{1,64}$'),
    name        text        NOT NULL CHECK (btrim(name) <> '' AND char_length(name) <= 120),
    description text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
    kind        text        NOT NULL CHECK (kind IN ('platform', 'event', 'module')),
    -- A role composed for one event; it is granted only there and goes with the event.
    event_id    uuid REFERENCES events (id) ON DELETE CASCADE,
    builtin     boolean     NOT NULL DEFAULT false,
    system      boolean     NOT NULL DEFAULT false,
    created_by  uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now(),
    CHECK (event_id IS NULL OR (kind = 'event' AND NOT builtin AND NOT system))
);

CREATE INDEX access_roles_event_idx ON access_roles (event_id) WHERE event_id IS NOT NULL;

CREATE TABLE access_role_rights
(
    role_key  text NOT NULL REFERENCES access_roles (key) ON DELETE CASCADE,
    right_key text NOT NULL,
    PRIMARY KEY (role_key, right_key)
);

INSERT INTO access_roles (key, name, description, kind, builtin, system)
VALUES
    ('super_admin', 'Full access', 'Every right on everything', 'platform', true, true),
    ('admin', 'Administrator', 'People, groups, all events and all modules; no platform settings or infrastructure', 'platform', false, false),
    ('admin_viewer', 'Observer', 'Sees everything and changes nothing, without flags, answers and personal data', 'platform', false, false),
    ('sysadmin', 'Infrastructure', 'Infrastructure, platform settings, the error journal and resource requests', 'platform', false, false),
    ('support', 'Support', 'Invite, block and unblock people', 'platform', false, false),
    ('event_owner', 'Owner', 'Every right on the event, and hands them out', 'event', false, true),
    ('event_manager', 'Manager', 'As the owner, without replacing the owner, archiving and verdicts', 'event', false, false),
    ('event_moderator', 'Moderator', 'Works in every section, does not handle the staff', 'event', false, false),
    ('event_jury', 'Jury', 'Sees tasks, attempts and right answers, and gives verdicts', 'event', false, false),
    ('event_teams', 'Teams', 'Participants, their personal data and teams', 'event', false, false),
    ('event_content', 'Content', 'Settings, pages and forms', 'event', false, false),
    ('event_lab_operator', 'Labs', 'Stands and the team of the moderators', 'event', false, false),
    ('event_communications', 'Communications', 'Pages and communications', 'event', false, false),
    ('event_observer', 'Observer', 'Sees the event without flags, answers and personal data', 'event', false, false),
    ('event_analyst', 'Analyst', 'Reads the analytics counts', 'event', false, false),
    ('event_task_author', 'Module author', 'Creates and attaches the modules of the event', 'event', false, false),
    ('module_uses', 'Uses', 'Adds a module to an event without seeing its flags', 'module', false, false),
    ('catalog_reader', 'Reads', 'Reads a module without its flags', 'module', false, false),
    ('catalog_author', 'Author', 'Writes modules and sees their flags', 'module', false, false),
    ('catalog_editor', 'Editor', 'As the author, and archives', 'module', false, false),
    ('module_export', 'Export', 'Exports a module; added to another role', 'module', false, false),
    ('module_owner', 'Module owner', 'Every right on one module; export with secrets is separate', 'module', false, true),
    ('catalog_manager', 'Catalog owner', 'Every right on every module', 'platform', false, false),
    ('cyberbrain_user', 'Cyber Brain', 'Cyber Brain chat and runs', 'platform', false, false);

INSERT INTO access_role_rights (role_key, right_key)
SELECT seed.role_key, unnest(seed.rights)
FROM (VALUES
    ('admin', ARRAY ['users.view', 'users.personal', 'users.invite', 'users.status', 'users.delete', 'roles.view',
        'roles.grant', 'groups.manage', 'audit.view', 'broadcast.view', 'broadcast.send', 'analytics.view',
        'event.see', 'event.create', 'event.basics.edit', 'event.limits.edit', 'event.stats_source',
        'event.archive', 'event.delete', 'event.owner.replace', 'event.open', 'event.settings.view',
        'event.settings.edit', 'event.run', 'event.pages.view', 'event.pages.edit', 'event.pages.delete',
        'event.forms.view', 'event.forms.edit', 'event.forms.answers', 'event.forms.review',
        'event.participants.view', 'event.participants.personal', 'event.participants.edit',
        'event.participants.signin', 'event.participants.delete', 'event.teams.view', 'event.teams.edit',
        'event.teams.delete', 'event.tasks.view', 'event.tasks.edit', 'event.tasks.show', 'event.tasks.hints',
        'event.tasks.scoring', 'event.tasks.remove', 'event.attempts.view', 'event.answers.view',
        'event.attempts.decide', 'event.verdicts.decide', 'event.fairplay.view', 'event.fairplay.answer',
        'event.results.view', 'event.results.edit', 'event.labs.view', 'event.labs.operate',
        'event.labs.modteam', 'event.preview', 'event.registry.view', 'event.registry.edit',
        'event.comms.view', 'event.comms.send', 'event.comms.delete', 'event.mail.secrets', 'event.stats.view',
        'event.stats.people', 'event.stats.sensitive', 'event.stats.review', 'event.export',
        'event.journal.view', 'event.staff.view', 'event.staff.grant', 'event.staff.revoke', 'module.list',
        'module.open.participant', 'module.open.full', 'module.flags.view', 'module.use', 'module.copy',
        'module.create', 'module.edit', 'module.publish', 'module.propose', 'module.proposals.decide',
        'module.checks', 'module.files', 'module.export', 'module.import', 'module.access.grant',
        'module.owner.replace', 'module.archive', 'module.delete', 'module.usage', 'module.elevation.request',
        'module.elevation.decide']),
    ('admin_viewer', ARRAY ['users.view', 'roles.view', 'audit.view', 'errors.view', 'settings.view', 'templates.view',
        'analytics.view', 'infra.view', 'event.see', 'event.open', 'event.settings.view', 'event.pages.view',
        'event.forms.view', 'event.participants.view', 'event.teams.view', 'event.tasks.view',
        'event.attempts.view', 'event.fairplay.view', 'event.results.view', 'event.labs.view',
        'event.registry.view', 'event.stats.view', 'event.journal.view', 'event.staff.view', 'module.list',
        'module.open.participant', 'module.open.full', 'module.usage']),
    ('sysadmin', ARRAY ['errors.view', 'errors.manage', 'settings.view', 'settings.edit', 'infra.view', 'infra.operate',
        'infra.agents', 'infra.delete', 'module.list', 'module.elevation.decide']),
    ('support', ARRAY ['users.view', 'users.invite', 'users.status']),
    ('event_owner', ARRAY ['event.see', 'event.basics.edit', 'event.archive', 'event.owner.replace', 'event.open',
        'event.settings.view', 'event.settings.edit', 'event.run', 'event.pages.view', 'event.pages.edit',
        'event.pages.delete', 'event.forms.view', 'event.forms.edit', 'event.forms.answers',
        'event.forms.review', 'event.participants.view', 'event.participants.personal',
        'event.participants.edit', 'event.participants.signin', 'event.participants.delete',
        'event.teams.view', 'event.teams.edit', 'event.teams.delete', 'event.tasks.view', 'event.tasks.edit',
        'event.tasks.show', 'event.tasks.hints', 'event.tasks.scoring', 'event.tasks.remove',
        'event.attempts.view', 'event.answers.view', 'event.attempts.decide', 'event.verdicts.decide',
        'event.fairplay.view', 'event.fairplay.answer', 'event.results.view', 'event.results.edit',
        'event.labs.view', 'event.labs.operate', 'event.labs.modteam', 'event.preview', 'event.registry.view',
        'event.registry.edit', 'event.comms.view', 'event.comms.send', 'event.comms.delete',
        'event.mail.secrets', 'event.stats.view', 'event.stats.people', 'event.stats.sensitive',
        'event.stats.review', 'event.export', 'event.journal.view', 'event.staff.view', 'event.staff.grant',
        'event.staff.revoke', 'module.list', 'module.open.participant', 'module.open.full',
        'module.flags.view', 'module.use', 'module.copy', 'module.create', 'module.edit', 'module.publish',
        'module.propose', 'module.checks', 'module.files', 'module.export', 'module.import', 'module.archive',
        'module.delete', 'module.usage', 'module.elevation.request']),
    ('event_manager', ARRAY ['event.see', 'event.basics.edit', 'event.open', 'event.settings.view', 'event.settings.edit',
        'event.run', 'event.pages.view', 'event.pages.edit', 'event.pages.delete', 'event.forms.view',
        'event.forms.edit', 'event.forms.answers', 'event.forms.review', 'event.participants.view',
        'event.participants.personal', 'event.participants.edit', 'event.participants.signin',
        'event.participants.delete', 'event.teams.view', 'event.teams.edit', 'event.teams.delete',
        'event.tasks.view', 'event.tasks.edit', 'event.tasks.show', 'event.tasks.hints', 'event.tasks.scoring',
        'event.tasks.remove', 'event.attempts.view', 'event.answers.view', 'event.attempts.decide',
        'event.fairplay.view', 'event.fairplay.answer', 'event.results.view', 'event.results.edit',
        'event.labs.view', 'event.labs.operate', 'event.labs.modteam', 'event.preview', 'event.registry.view',
        'event.registry.edit', 'event.comms.view', 'event.comms.send', 'event.comms.delete',
        'event.mail.secrets', 'event.stats.view', 'event.stats.people', 'event.stats.sensitive',
        'event.stats.review', 'event.export', 'event.journal.view', 'event.staff.view', 'event.staff.grant',
        'event.staff.revoke', 'module.list', 'module.open.participant', 'module.open.full',
        'module.flags.view', 'module.use', 'module.copy', 'module.create', 'module.edit', 'module.publish',
        'module.propose', 'module.checks', 'module.files', 'module.export', 'module.import', 'module.archive',
        'module.delete', 'module.usage', 'module.elevation.request']),
    ('event_moderator', ARRAY ['event.see', 'event.open', 'event.settings.view', 'event.settings.edit', 'event.run',
        'event.pages.view', 'event.pages.edit', 'event.pages.delete', 'event.forms.view', 'event.forms.edit',
        'event.forms.answers', 'event.forms.review', 'event.participants.view', 'event.participants.personal',
        'event.participants.edit', 'event.participants.signin', 'event.participants.delete',
        'event.teams.view', 'event.teams.edit', 'event.teams.delete', 'event.tasks.view', 'event.tasks.edit',
        'event.tasks.show', 'event.tasks.hints', 'event.tasks.scoring', 'event.tasks.remove',
        'event.attempts.view', 'event.answers.view', 'event.attempts.decide', 'event.fairplay.view',
        'event.fairplay.answer', 'event.results.view', 'event.results.edit', 'event.labs.view',
        'event.labs.operate', 'event.labs.modteam', 'event.preview', 'event.registry.view',
        'event.registry.edit', 'event.comms.view', 'event.comms.send', 'event.comms.delete',
        'event.mail.secrets', 'event.stats.view', 'event.stats.people', 'event.stats.sensitive',
        'event.stats.review', 'event.export', 'event.journal.view', 'module.list', 'module.open.participant',
        'module.open.full', 'module.flags.view', 'module.use', 'module.copy', 'module.create', 'module.edit',
        'module.publish', 'module.propose', 'module.checks', 'module.files', 'module.export', 'module.import',
        'module.archive', 'module.delete', 'module.usage', 'module.elevation.request']),
    ('event_jury', ARRAY ['event.see', 'event.open', 'event.tasks.view', 'event.attempts.view', 'event.answers.view',
        'event.verdicts.decide', 'event.fairplay.view', 'event.results.view']),
    ('event_teams', ARRAY ['event.see', 'event.open', 'event.forms.view', 'event.forms.answers', 'event.forms.review',
        'event.participants.view', 'event.participants.personal', 'event.participants.edit',
        'event.participants.signin', 'event.participants.delete', 'event.teams.view', 'event.teams.edit',
        'event.teams.delete']),
    ('event_content', ARRAY ['event.see', 'event.open', 'event.settings.view', 'event.settings.edit', 'event.pages.view',
        'event.pages.edit', 'event.pages.delete', 'event.forms.view', 'event.forms.edit']),
    ('event_lab_operator', ARRAY ['event.see', 'event.open', 'event.tasks.view', 'event.labs.view', 'event.labs.operate',
        'event.labs.modteam', 'event.registry.view']),
    ('event_communications', ARRAY ['event.see', 'event.open', 'event.pages.view', 'event.pages.edit', 'event.pages.delete',
        'event.comms.view', 'event.comms.send', 'event.comms.delete']),
    ('event_observer', ARRAY ['event.see', 'event.open', 'event.settings.view', 'event.pages.view', 'event.forms.view',
        'event.participants.view', 'event.teams.view', 'event.tasks.view', 'event.attempts.view',
        'event.fairplay.view', 'event.results.view', 'event.labs.view', 'event.registry.view',
        'event.stats.view', 'event.journal.view', 'event.staff.view']),
    ('event_analyst', ARRAY ['event.see', 'event.open', 'event.stats.view']),
    ('event_task_author', ARRAY ['event.see', 'event.open', 'event.tasks.view', 'event.tasks.edit', 'event.tasks.remove',
        'event.registry.view', 'module.list', 'module.open.full', 'module.flags.view', 'module.use',
        'module.create', 'module.edit', 'module.checks', 'module.files']),
    ('module_uses', ARRAY ['module.list', 'module.open.participant', 'module.use']),
    ('catalog_reader', ARRAY ['module.list', 'module.open.full']),
    ('catalog_author', ARRAY ['module.list', 'module.open.full', 'module.flags.view', 'module.create', 'module.edit',
        'module.publish', 'module.checks', 'module.files', 'module.elevation.request']),
    ('catalog_editor', ARRAY ['module.list', 'module.open.full', 'module.flags.view', 'module.create', 'module.edit',
        'module.publish', 'module.checks', 'module.files', 'module.archive', 'module.elevation.request']),
    ('module_export', ARRAY ['module.list', 'module.open.full', 'module.flags.view', 'module.export']),
    ('module_owner', ARRAY ['module.list', 'module.open.participant', 'module.open.full', 'module.flags.view', 'module.use',
        'module.copy', 'module.create', 'module.edit', 'module.publish', 'module.propose', 'module.checks',
        'module.files', 'module.export', 'module.import', 'module.access.grant', 'module.owner.replace',
        'module.archive', 'module.delete', 'module.usage', 'module.elevation.request']),
    ('catalog_manager', ARRAY ['module.list', 'module.open.participant', 'module.open.full', 'module.flags.view', 'module.use',
        'module.copy', 'module.create', 'module.edit', 'module.publish', 'module.propose',
        'module.proposals.decide', 'module.checks', 'module.files', 'module.export', 'module.export.secrets',
        'module.import', 'module.access.grant', 'module.owner.replace', 'module.archive', 'module.delete',
        'module.usage', 'module.elevation.request', 'module.elevation.decide']),
    ('cyberbrain_user', ARRAY ['brain.use'])) AS seed (role_key, rights);

-- A role that is granted cannot be removed.
ALTER TABLE access_grants
    ADD CONSTRAINT access_grants_role_fkey FOREIGN KEY (role_key) REFERENCES access_roles (key);
ALTER TABLE event_access_grants
    ADD CONSTRAINT event_access_grants_role_fkey FOREIGN KEY (role_key) REFERENCES access_roles (key);

CREATE INDEX access_grants_role_idx ON access_grants (role_key);
CREATE INDEX event_access_grants_role_idx ON event_access_grants (role_key);

CREATE FUNCTION access_grant_role_scope() RETURNS trigger
    LANGUAGE plpgsql AS
$$
DECLARE
    role_event uuid;
BEGIN
    SELECT event_id INTO role_event FROM access_roles WHERE key = NEW.role_key;
    IF role_event IS NOT NULL AND (TG_TABLE_NAME = 'access_grants' OR role_event IS DISTINCT FROM
                                                                      (to_jsonb(NEW) ->> 'event_id')::uuid) THEN
        RAISE EXCEPTION 'a role of one event is granted only at that event'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'access_grant_role_scope_check';
    END IF;
    RETURN NEW;
END
$$;

CREATE TRIGGER access_grants_role_scope
    BEFORE INSERT OR UPDATE OF role_key
    ON access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_grant_role_scope();

CREATE TRIGGER event_access_grants_role_scope
    BEFORE INSERT OR UPDATE OF role_key, event_id
    ON event_access_grants
    FOR EACH ROW
EXECUTE FUNCTION access_grant_role_scope();

-- A change of the rights of a role changes what every holder holds: their access_version moves with it, once for a
-- statement however many rights it changes.
CREATE FUNCTION access_bump_role_holders(p_roles text[]) RETURNS void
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

CREATE FUNCTION access_role_rights_added_or_removed() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM access_bump_role_holders(ARRAY(SELECT DISTINCT role_key FROM changed));
    RETURN NULL;
END
$$;

CREATE FUNCTION access_role_rights_updated() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    PERFORM access_bump_role_holders(ARRAY(SELECT role_key FROM previous UNION SELECT role_key FROM changed));
    RETURN NULL;
END
$$;

CREATE TRIGGER access_role_rights_added
    AFTER INSERT
    ON access_role_rights
    REFERENCING NEW TABLE AS changed
    FOR EACH STATEMENT
EXECUTE FUNCTION access_role_rights_added_or_removed();

CREATE TRIGGER access_role_rights_removed
    AFTER DELETE
    ON access_role_rights
    REFERENCING OLD TABLE AS changed
    FOR EACH STATEMENT
EXECUTE FUNCTION access_role_rights_added_or_removed();

CREATE TRIGGER access_role_rights_changed
    AFTER UPDATE
    ON access_role_rights
    REFERENCING OLD TABLE AS previous NEW TABLE AS changed
    FOR EACH STATEMENT
EXECUTE FUNCTION access_role_rights_updated();
