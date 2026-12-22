-- Theory and the new answer kinds on events.

-- What makes an answer of a team right when no single value is pinned (accepted spellings, pattern, options, pairs). It is
-- never sent to a participant.
ALTER TABLE team_challenges ADD COLUMN answer_key jsonb;

-- How a task is answered: 0 flag, 1 text, 2 reviewed, 3 one option, 4 several options, 5 matching, 6 theory (read only).
-- A copy of what the snapshot says, so that queries filter on a column.
ALTER TABLE event_challenges ADD COLUMN task_type smallint NOT NULL DEFAULT 0;

UPDATE event_challenges
SET task_type = CASE WHEN snapshot -> 'answer' ->> 'reviewed' = 'true' THEN 2 ELSE 1 END
WHERE snapshot -> 'answer' ->> 'type' = 'text';

-- The share of the task's value an answer earned, in thousandths.
ALTER TABLE challenge_attempts ADD COLUMN credit smallint NOT NULL DEFAULT 0;

UPDATE challenge_attempts SET credit = 1000 WHERE correct;

-- Wrong answers a team may send to a choice or a matching task; NULL is unlimited.
ALTER TABLE event_configs ADD COLUMN max_choice_attempts integer DEFAULT 1;
