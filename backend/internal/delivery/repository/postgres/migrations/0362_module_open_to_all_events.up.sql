-- A module has one list of whom it is opened to: people, groups and wide recipients. "All events" is the first wide
-- recipient (the academy and an organisation may follow): it comes only from an accepted proposal, at the level "Uses",
-- and carries the version that was accepted. Everybody who reaches a module only through it sees exactly that version.
ALTER TABLE module_access_grants
    DROP CONSTRAINT module_access_grants_subject_type_check,
    ADD CONSTRAINT module_access_grants_subject_type_check CHECK (subject_type IN ('user', 'group', 'all_events')),
    ADD COLUMN version_id uuid REFERENCES exercise_versions (id) ON DELETE CASCADE,
    ADD CONSTRAINT module_access_grants_wide_check CHECK ((subject_type = 'all_events') = (version_id IS NOT NULL)),
    ADD CONSTRAINT module_access_grants_wide_role_check CHECK (subject_type <> 'all_events'
        OR (role_key = 'module_uses' AND subject_id = '00000000-0000-0000-0000-000000000000'));

CREATE OR REPLACE FUNCTION access_grant_subject_exists() RETURNS trigger
    LANGUAGE plpgsql AS
$$
BEGIN
    IF NEW.subject_type = 'group' THEN
        PERFORM 1 FROM access_groups WHERE id = NEW.subject_id FOR KEY SHARE;
        IF NOT FOUND THEN
            RAISE foreign_key_violation USING MESSAGE = 'the group of the grant does not exist';
        END IF;
    ELSIF NEW.subject_type = 'user' THEN
        PERFORM 1 FROM users WHERE id = NEW.subject_id FOR KEY SHARE;
        IF NOT FOUND THEN
            RAISE foreign_key_violation USING MESSAGE = 'the user of the grant does not exist';
        END IF;
    END IF;
    RETURN NEW;
END
$$;

-- The ordinal of a version among the published ones of its module (0: never published).
CREATE FUNCTION exercise_version_number(p_version_id uuid) RETURNS integer
    LANGUAGE sql
    STABLE
AS
$$
SELECT count(*)::integer
FROM exercise_versions v
         JOIN exercise_versions this ON this.id = p_version_id AND this.exercise_id = v.exercise_id
WHERE v.published_at IS NOT NULL
  AND v.published_at <= this.published_at
$$;

-- A proposal offers one published version to a wide recipient. base_version_id is what that recipient had then.
ALTER TABLE exercise_proposals
    DROP CONSTRAINT exercise_proposals_status_check,
    ADD CONSTRAINT exercise_proposals_status_check CHECK (status IN (0, 1, 2, 3, 4)),
    ADD COLUMN recipient_type  text NOT NULL DEFAULT 'all_events' CHECK (recipient_type IN ('all_events')),
    ADD COLUMN version_id      uuid REFERENCES exercise_versions (id) ON DELETE CASCADE,
    ADD COLUMN base_version_id uuid REFERENCES exercise_versions (id) ON DELETE SET NULL;

UPDATE exercise_proposals p
SET version_id = e.published_version_id
FROM exercises e
WHERE e.id = p.exercise_id;

-- A module of an event is no longer proposed: what waits is withdrawn.
UPDATE exercise_proposals p
SET status     = 4,
    decided_at = now()
FROM exercises e
WHERE e.id = p.exercise_id
  AND e.scope = 1
  AND p.status = 0;

-- Who may choose modules for an event somewhere: whom "all events" reaches.
CREATE FUNCTION access_chooses_modules(p_user_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM access_holdings h
               WHERE h.user_id = p_user_id
                 AND access_role_has(h.role_key, 'event.tasks.edit'))
$$;

-- The version "all events" has: none for a module that is not opened, is archived or belongs to an event.
CREATE FUNCTION exercise_wide_version(p_exercise_id uuid) RETURNS uuid
    LANGUAGE sql
    STABLE
AS
$$
SELECT g.version_id
FROM module_access_grants g
         JOIN exercises e ON e.id = g.exercise_id AND e.scope = 0 AND e.archived_at IS NULL
WHERE g.exercise_id = p_exercise_id
  AND g.subject_type = 'all_events'
  AND (g.expires_at IS NULL OR g.expires_at > now())
LIMIT 1
$$;

-- Reading by the person's own grounds (a role on everything, at the owning event, or on the module).
CREATE FUNCTION exercise_readable_directly(p_exercise_id uuid, p_viewer_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
                        JOIN access_holdings h ON h.user_id = p_viewer_id AND access_role_has(h.role_key, 'module.list')
               WHERE e.id = p_exercise_id
                 AND (h.event_id IS NULL
                   OR (e.scope = 1 AND h.event_id = e.owner_event_id)))
    OR EXISTS (SELECT 1
               FROM module_access_grants g
                        JOIN users u ON u.id = p_viewer_id AND u.status = 'active' AND u.deleted_at IS NULL
               WHERE g.exercise_id = p_exercise_id
                 AND (g.expires_at IS NULL OR g.expires_at > now())
                 AND access_role_has(g.role_key, 'module.list')
                 AND ((g.subject_type = 'user' AND g.subject_id = p_viewer_id)
                   OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                            FROM access_groups ag
                                                                     JOIN access_group_members m ON m.group_id = ag.id
                                                            WHERE ag.id = g.subject_id
                                                              AND ag.archived_at IS NULL
                                                              AND m.user_id = p_viewer_id))))
$$;

CREATE OR REPLACE FUNCTION exercise_readable_by(p_exercise_id uuid, p_viewer_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT exercise_readable_directly(p_exercise_id, p_viewer_id)
           OR (exercise_wide_version(p_exercise_id) IS NOT NULL AND access_chooses_modules(p_viewer_id))
$$;

-- The published version the person sees (viewer NULL: who sees every module): the latest one by their own grounds,
-- else the accepted one of "all events".
CREATE FUNCTION exercise_public_version(p_exercise_id uuid, p_viewer_id uuid) RETURNS uuid
    LANGUAGE sql
    STABLE
AS
$$
SELECT CASE
           WHEN p_viewer_id IS NULL OR exercise_readable_directly(p_exercise_id, p_viewer_id)
               THEN (SELECT published_version_id FROM exercises WHERE id = p_exercise_id)
           WHEN access_chooses_modules(p_viewer_id)
               THEN exercise_wide_version(p_exercise_id)
           END
$$;

CREATE FUNCTION exercise_usable_directly(p_exercise_id uuid, p_user_id uuid, p_event_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT EXISTS (SELECT 1
               FROM exercises e
               WHERE e.id = p_exercise_id
                 AND ((e.scope = 1 AND e.owner_event_id = p_event_id)
                   OR (e.scope = 0 AND (EXISTS (SELECT 1
                                                FROM access_holdings h
                                                WHERE h.user_id = p_user_id
                                                  AND h.event_id IS NULL
                                                  AND access_role_has(h.role_key, 'module.use'))
                       OR EXISTS (SELECT 1
                                  FROM module_access_grants g
                                           JOIN users u ON u.id = p_user_id AND u.status = 'active' AND u.deleted_at IS NULL
                                  WHERE g.exercise_id = e.id
                                    AND (g.expires_at IS NULL OR g.expires_at > now())
                                    AND access_role_has(g.role_key, 'module.use')
                                    AND ((g.subject_type = 'user' AND g.subject_id = p_user_id)
                                      OR (g.subject_type = 'group' AND EXISTS (SELECT 1
                                                                               FROM access_groups ag
                                                                                        JOIN access_group_members m ON m.group_id = ag.id
                                                                               WHERE ag.id = g.subject_id
                                                                                 AND ag.archived_at IS NULL
                                                                                 AND m.user_id = p_user_id))))))))
$$;

-- The version the person may connect to the event now: the latest published one by their own grounds, else the accepted
-- one of "all events". The route asks the right on the tasks of the event.
CREATE FUNCTION exercise_usable_version(p_exercise_id uuid, p_user_id uuid, p_event_id uuid) RETURNS uuid
    LANGUAGE sql
    STABLE
AS
$$
SELECT CASE
           WHEN exercise_usable_directly(p_exercise_id, p_user_id, p_event_id)
               THEN (SELECT published_version_id FROM exercises WHERE id = p_exercise_id)
           ELSE exercise_wide_version(p_exercise_id)
           END
$$;

CREATE OR REPLACE FUNCTION exercise_usable_by(p_exercise_id uuid, p_user_id uuid, p_event_id uuid) RETURNS boolean
    LANGUAGE sql
    STABLE
AS
$$
SELECT exercise_usable_directly(p_exercise_id, p_user_id, p_event_id)
           OR exercise_wide_version(p_exercise_id) IS NOT NULL
$$;

-- The new notice and the wording of the three that exist.
INSERT INTO notification_in_app_templates
    (id, notification_type, status, title, body, link, icon, tone, surface,
     auto_dismiss_ms, actions, dismissible, published_at)
SELECT gen_random_uuid(), 'exercise.proposal.returned', 'published', 'Завдання повернуто із зауваженнями',
       'Завдання «{{.exercise_name}}»: {{.decision_note}}', link, 'warning', 'warning', surface, auto_dismiss_ms, actions,
       dismissible, now()
FROM notification_in_app_templates
WHERE notification_type = 'exercise.proposal.rejected'
  AND scope_event_id IS NULL
  AND status = 'published';

UPDATE notification_in_app_templates t
SET title = seed.title,
    body  = seed.body
FROM (VALUES ('exercise.proposal.submitted', 'Пропозиція вправи', 'Пропозиція завдання',
              '{{.proposer_name}} пропонує відкрити завдання «{{.exercise_name}}» усім заходам.'),
             ('exercise.proposal.approved', 'Пропозицію схвалено', 'Пропозицію прийнято',
              'Версію завдання «{{.exercise_name}}» прийнято для всіх заходів.'),
             ('exercise.proposal.rejected', 'Пропозицію відхилено', 'Пропозицію відхилено',
              'Пропозицію завдання «{{.exercise_name}}» відхилено: {{.decision_note}}')) AS seed(type, was, title, body)
WHERE t.notification_type = seed.type
  AND t.scope_event_id IS NULL
  AND t.title = seed.was;
