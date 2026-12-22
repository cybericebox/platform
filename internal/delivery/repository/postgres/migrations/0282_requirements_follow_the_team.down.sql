DROP TRIGGER IF EXISTS event_requirements_follow_team_update ON event_participants;
DROP TRIGGER IF EXISTS event_requirements_follow_team_insert ON event_participants;
DROP FUNCTION IF EXISTS event_requirements_follow_team();

-- One answer per person and version again: of several (one per team) the newest stays.
DELETE FROM event_form_answers a
    USING event_form_answers b
WHERE a.form_version_id = b.form_version_id
  AND a.user_id = b.user_id
  AND a.team_id <> b.team_id
  AND (a.submitted_at, a.team_id) < (b.submitted_at, b.team_id);
ALTER TABLE event_form_answers
    DROP CONSTRAINT event_form_answers_pkey,
    ADD CONSTRAINT event_form_answers_pkey PRIMARY KEY (form_version_id, user_id);
ALTER TABLE event_form_answers
    DROP COLUMN team_id;
ALTER TABLE event_form_deliveries
    DROP COLUMN team_id;
