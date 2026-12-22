DROP TRIGGER event_teams_mark_retention ON event_teams;
DROP FUNCTION event_teams_mark_retention();
DROP TRIGGER event_form_answers_mark_sensitive ON event_form_answers;
DROP FUNCTION event_form_answers_mark_sensitive();
DROP FUNCTION event_answer_keys_written(jsonb, jsonb, text[]);
ALTER TABLE event_teams
    DROP COLUMN sensitive_changed_at,
    DROP COLUMN admitted_at;
ALTER TABLE event_form_answers
    DROP COLUMN sensitive_changed_at;
