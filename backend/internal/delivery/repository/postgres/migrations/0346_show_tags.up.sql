-- Whether participants see the tags of a module. Off unless the organiser turns it on: a tag may give a task away.
ALTER TABLE event_configs
    ADD COLUMN show_tags boolean NOT NULL DEFAULT false;
