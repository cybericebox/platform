-- The log of the organiser's actions of an event: who changed what, when, from what to what, and why. It is written in
-- the same transaction as the change it records (internal/useCase/event/journal.go), never rewritten, and removed with
-- the event. before and after are short facts about the changed settings (a flag, a time, a count), never a person's
-- name, address or answer; people and teams are named by id only. actor_id is the staff member; deleting the account
-- keeps the row without the link (the same rule as the other logs). object_label names a task, page or form for the
-- reader of the log; it is empty for people and teams.
CREATE TABLE event_journal
(
    id           uuid PRIMARY KEY,
    event_id     uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    at           timestamptz NOT NULL,
    actor_id     uuid REFERENCES users (id) ON DELETE SET NULL,
    action       text        NOT NULL CHECK (char_length(action) BETWEEN 3 AND 64),
    object_type  text        NOT NULL CHECK (char_length(object_type) BETWEEN 2 AND 32),
    object_id    uuid,
    object_label text        NOT NULL DEFAULT '' CHECK (char_length(object_label) <= 200),
    before       jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(before) = 'object'),
    after        jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(after) = 'object'),
    reason       text        NOT NULL DEFAULT '' CHECK (char_length(reason) <= 1000)
);
CREATE INDEX event_journal_event_at_idx ON event_journal (event_id, at DESC, id DESC);
CREATE INDEX event_journal_object_idx ON event_journal (event_id, object_type, object_id, at DESC);
CREATE INDEX event_journal_actor_idx ON event_journal (actor_id) WHERE actor_id IS NOT NULL;
