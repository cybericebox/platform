DELETE FROM platform_signal_notification_defaults WHERE signal_type = 'event.tasks.hidden';

DROP TABLE IF EXISTS event_hidden_task_states;

ALTER TABLE event_configs
    ADD COLUMN hints_disabled boolean NOT NULL DEFAULT false;
