DELETE FROM event_module_notice_states WHERE part_id <> '00000000-0000-0000-0000-000000000000';
ALTER TABLE event_module_notice_states
    DROP CONSTRAINT event_module_notice_states_pkey,
    ADD PRIMARY KEY (event_id);
ALTER TABLE event_module_notice_states DROP COLUMN part_id;
