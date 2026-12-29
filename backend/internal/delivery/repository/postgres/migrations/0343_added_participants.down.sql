CREATE OR REPLACE FUNCTION event_participant_public_name(p_event_id uuid, p_user_id uuid)
    RETURNS text
    LANGUAGE sql
    STABLE
AS
$$
SELECT COALESCE(
               CASE WHEN config.allow_pseudonyms THEN NULLIF(btrim(participant.pseudonym), '') END,
               NULLIF(btrim(concat_ws(' ', person.first_name, person.last_name)), ''),
               'Учасник')
FROM users person
         LEFT JOIN event_participants participant
                   ON participant.event_id = p_event_id AND participant.user_id = person.id
         LEFT JOIN event_configs config ON config.event_id = p_event_id
WHERE person.id = p_user_id
$$;

DROP FUNCTION event_shown_name(uuid, uuid, text);
DROP FUNCTION event_participant_unanswered(boolean, smallint, timestamptz);
ALTER TABLE event_participants
    DROP COLUMN confirmed_at;
