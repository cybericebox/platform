-- A person an organiser adds takes part at once. confirmed_at is when they agreed with the rules of the event (or
-- first came in, when there are none); until then an added person counts as not answered yet.
ALTER TABLE event_participants
    ADD COLUMN confirmed_at timestamptz;

UPDATE event_participants
SET confirmed_at = COALESCE(decided_at, created_at)
WHERE status = 2;

-- Added by an organiser and not answered: the old pending invitation, or approved and not confirmed yet.
CREATE FUNCTION event_participant_unanswered(p_invited boolean, p_status smallint, p_confirmed_at timestamptz)
    RETURNS boolean
    LANGUAGE sql
    IMMUTABLE
AS
$$
SELECT p_invited AND (p_status = 1 OR (p_status = 2 AND p_confirmed_at IS NULL))
$$;

-- Until an added person answers, nobody is told the name of their account: neither the organizer, who typed only the
-- address, nor the others. Their own pseudonym is theirs to show.
CREATE FUNCTION event_shown_name(p_event_id uuid, p_user_id uuid, p_name text)
    RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT CASE
           WHEN EXISTS (SELECT 1
                        FROM event_participants participant
                        WHERE participant.event_id = p_event_id
                          AND participant.user_id = p_user_id
                          AND event_participant_unanswered(participant.invited, participant.status, participant.confirmed_at))
               THEN ''
           ELSE p_name END
$$;

CREATE OR REPLACE FUNCTION event_participant_public_name(p_event_id uuid, p_user_id uuid)
    RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT COALESCE(
               CASE WHEN config.allow_pseudonyms THEN NULLIF(btrim(participant.pseudonym), '') END,
               NULLIF(btrim(event_shown_name(p_event_id, person.id, concat_ws(' ', person.first_name, person.last_name))), ''),
               'Учасник')
FROM users person
         LEFT JOIN event_participants participant
                   ON participant.event_id = p_event_id AND participant.user_id = person.id
         LEFT JOIN event_configs config ON config.event_id = p_event_id
WHERE person.id = p_user_id
$$;

-- New texts of the letter and the bell of an added person. Source of truth: internal/model/notification/emaildefaults
-- and inappdefaults. Templates an admin edited are left alone.
UPDATE notification_email_templates
SET subject = $s$Вас додали до заходу «{{.event_name}}»$s$, preheader = $s$Вас додали до заходу$s$,
    body = $j$[{"align":"left","type":"logo","width_px":44},{"content":{"root":{"children":[{"children":[{"format":0,"text":"Вас додали до заходу","type":"text"}],"tag":"h1","type":"heading"},{"children":[{"format":0,"text":"Організатори додали вас до заходу «","type":"text"},{"type":"variable","varName":"event_name"},{"format":0,"text":"».","type":"text"}],"type":"paragraph"},{"children":[{"type":"variable","varName":"next_step"}],"type":"paragraph"}],"type":"root"}},"type":"rich_text"},{"items":[{"label":"Захід","value":"{{event_name}}"}],"type":"facts"},{"align":"left","label":"{{open_label}}","type":"button","url":"{{invite_url}}"},{"content":{"root":{"children":[{"children":[{"format":0,"text":"Кнопка не відкривається? Скопіюйте це посилання в браузер:","type":"text"}],"type":"paragraph"},{"children":[{"children":[{"type":"variable","varName":"invite_url"}],"type":"link","url":"{{invite_url}}"}],"type":"paragraph"}],"type":"root"}},"type":"rich_text"}]$j$, updated_at = now()
WHERE notification_type = 'participant.invitation.sent' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;

UPDATE notification_email_templates
SET subject = $s$Вас додали до заходу «{{.event_name}}»$s$, preheader = $s$Вас додали до заходу$s$,
    body = $j$[{"align":"left","type":"logo","width_px":44},{"content":{"root":{"children":[{"children":[{"format":0,"text":"Вас додали до заходу","type":"text"}],"tag":"h1","type":"heading"},{"children":[{"format":0,"text":"Організатори додали вас до заходу «","type":"text"},{"type":"variable","varName":"event_name"},{"format":0,"text":"».","type":"text"}],"type":"paragraph"},{"children":[{"type":"variable","varName":"next_step"}],"type":"paragraph"},{"children":[{"format":0,"text":"Ваша команда: «","type":"text"},{"type":"variable","varName":"team_name"},{"format":0,"text":"».","type":"text"}],"type":"paragraph"}],"type":"root"}},"type":"rich_text"},{"items":[{"label":"Захід","value":"{{event_name}}"}],"type":"facts"},{"align":"left","label":"{{open_label}}","type":"button","url":"{{invite_url}}"},{"content":{"root":{"children":[{"children":[{"format":0,"text":"Кнопка не відкривається? Скопіюйте це посилання в браузер:","type":"text"}],"type":"paragraph"},{"children":[{"children":[{"type":"variable","varName":"invite_url"}],"type":"link","url":"{{invite_url}}"}],"type":"paragraph"}],"type":"root"}},"type":"rich_text"}]$j$, updated_at = now()
WHERE notification_type = 'participant.team_invitation.sent' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;

UPDATE notification_in_app_templates
SET title = $s$Вас додали до заходу$s$, body = $s$Ви учасник заходу «{{.event_name}}».{{.bell_rules}}$s$, link = $s${{.event_url}}$s$,
    title_en = $s$You were added to an event$s$, body_en = $s$You take part in «{{.event_name}}».{{.bell_rules}}$s$, updated_at = now()
WHERE notification_type = 'participant.invitation.sent' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;

UPDATE notification_in_app_templates
SET title = $s$Вас додали до заходу$s$, body = $s$Ви учасник заходу «{{.event_name}}», команда «{{.team_name}}».{{.bell_rules}}$s$, link = $s${{.event_url}}$s$,
    title_en = $s$You were added to an event$s$, body_en = $s$You take part in «{{.event_name}}», team «{{.team_name}}».{{.bell_rules}}$s$, updated_at = now()
WHERE notification_type = 'participant.team_invitation.sent' AND scope_event_id IS NULL AND updated_by_user_id IS NULL;
