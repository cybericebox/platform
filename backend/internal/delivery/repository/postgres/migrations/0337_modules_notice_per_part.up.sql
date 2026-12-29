-- A notice about the modules is claimed per part: every part of an event has its own opening.
ALTER TABLE event_module_notice_states
    ADD COLUMN part_id uuid NOT NULL DEFAULT '00000000-0000-0000-0000-000000000000';
ALTER TABLE event_module_notice_states
    DROP CONSTRAINT event_module_notice_states_pkey,
    ADD PRIMARY KEY (event_id, part_id);

-- New texts with the part and the reason: the untouched platform templates are seeded again at the next start.
DELETE FROM notification_in_app_templates
WHERE notification_type = 'event.modules.none_visible' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;
DELETE FROM notification_email_templates
WHERE notification_type = 'event.modules.none_visible' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;
