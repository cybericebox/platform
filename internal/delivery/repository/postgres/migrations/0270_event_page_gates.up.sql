-- A page of an event can block things until a person confirms it (rules, a safety briefing). The setting is the
-- organiser's and is not part of the page draft: it holds at once. A confirmation keeps the confirmed version of the page
-- text, the time and the person (always the person themself); an organiser can only waive it, and a waiver keeps who,
-- when and why. A new version number asks everybody again.
CREATE TABLE event_page_gates
(
    page_id    uuid PRIMARY KEY REFERENCES event_pages (id) ON DELETE CASCADE,
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    blocks     jsonb       NOT NULL DEFAULT '[]'::jsonb,
    version    integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
    updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
    updated_at timestamptz NOT NULL
);

CREATE INDEX event_page_gates_event_idx ON event_page_gates (event_id);

CREATE TABLE event_page_confirmations
(
    page_id           uuid        NOT NULL REFERENCES event_pages (id) ON DELETE CASCADE,
    event_id          uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id           uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    confirmed_version integer,
    confirmed_at      timestamptz,
    waived_version    integer,
    waived_by         uuid REFERENCES users (id) ON DELETE SET NULL,
    waived_at         timestamptz,
    waive_reason      text        NOT NULL DEFAULT '',
    PRIMARY KEY (page_id, user_id),
    CHECK ((confirmed_version IS NULL) = (confirmed_at IS NULL)),
    CHECK ((waived_version IS NULL) = (waived_at IS NULL)),
    CHECK (confirmed_at IS NOT NULL OR waived_at IS NOT NULL)
);

CREATE INDEX event_page_confirmations_user_idx ON event_page_confirmations (event_id, user_id);
