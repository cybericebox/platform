-- Staff invitations of an event (spec §6.4, the page of the event staff): an invitation names an e-mail address, a role at
-- the event and an optional end of the grant. It becomes the grant when this very address signs in with a confirmed
-- account (the account is active) and the address is not an approved participant of the event. It is valid for 14 days
-- and may be withdrawn. No account is created and the address is never written to the event journal.

CREATE TABLE event_staff_invitations
(
    id            uuid PRIMARY KEY     DEFAULT gen_random_uuid(),
    event_id      uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    email         text        NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) <= 254),
    role_key      text        NOT NULL,
    -- The end of the grant the invitation will make; null: no end.
    expires_at    timestamptz,
    invited_by    uuid REFERENCES users (id) ON DELETE SET NULL,
    created_at    timestamptz NOT NULL DEFAULT now(),
    valid_until   timestamptz NOT NULL,
    -- When the letter was delivered: only what the page shows (the limits read event_staff_letter_attempts).
    mailed_at     timestamptz,
    closed_at     timestamptz,
    closed_reason text CHECK (closed_reason IN ('claimed', 'withdrawn', 'refused')),
    claimed_by    uuid REFERENCES users (id) ON DELETE SET NULL,
    CHECK ((closed_at IS NULL) = (closed_reason IS NULL))
);

-- One row per attempt to write to an address, stamped in the locked transaction that decides, before the letter is sent, and
-- never cleared or changed by a renewal or a withdrawal: the pause of one address in one event, the letters a day to one address over
-- all events and the letters an hour of one event are counted from it. A failed delivery is an attempt too.
CREATE TABLE event_staff_letter_attempts
(
    id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id     uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    email        text        NOT NULL CHECK (email = lower(btrim(email)) AND char_length(email) <= 254),
    attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_staff_letter_attempts_email_idx ON event_staff_letter_attempts (email, attempted_at);
CREATE INDEX event_staff_letter_attempts_event_idx ON event_staff_letter_attempts (event_id, attempted_at);

-- A person who stopped being a moderator or an observer still has a VPN client in the moderators team. The drop is written in the
-- transaction of the change and done by the pass of the lab access (best effort right after the commit), so a process that dies
-- between the two leaves nothing undone.
CREATE TABLE event_lab_client_drops
(
    id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    event_id   uuid        NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    user_id    uuid        NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX event_lab_client_drops_event_idx ON event_lab_client_drops (event_id);

-- One open invitation per address, event and role: a second invitation renews the first.
CREATE UNIQUE INDEX event_staff_invitations_open_idx ON event_staff_invitations (event_id, email, role_key) WHERE closed_at IS NULL;
CREATE INDEX event_staff_invitations_email_idx ON event_staff_invitations (email) WHERE closed_at IS NULL;

-- The grant journal also records the invitations (the subject of such a row is the invitation) and a change of the end.
ALTER TABLE access_grant_log
    DROP CONSTRAINT access_grant_log_action_check,
    ADD CONSTRAINT access_grant_log_action_check CHECK (action IN ('grant', 'revoke', 'group.create', 'group.update',
                                                                   'group.archive', 'member.add', 'member.remove',
                                                                   'update', 'invite', 'invite.withdraw')),
    DROP CONSTRAINT access_grant_log_subject_type_check,
    ADD CONSTRAINT access_grant_log_subject_type_check CHECK (subject_type IN ('user', 'group', 'invitation'));
