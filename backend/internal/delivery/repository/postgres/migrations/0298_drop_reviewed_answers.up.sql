-- Every answer is checked by the system: the question a person reviewed is gone. What was stored of it stays readable as a
-- text question that accepts any answer which is not blank.

UPDATE exercise_versions v
SET variants = (
    SELECT jsonb_agg(CASE WHEN jsonb_typeof(x.variant -> 'tasks') = 'array' THEN jsonb_set(x.variant, '{tasks}', (
               SELECT COALESCE(jsonb_agg(CASE WHEN t.task -> 'check' ? 'reviewed' THEN jsonb_set(t.task, '{check}',
                          ((t.task -> 'check') - 'reviewed') || jsonb_build_object('answer', jsonb_strip_nulls(jsonb_build_object(
                              'type', 'text', 'pattern', '.*\S.*',
                              'input_hint', NULLIF(t.task -> 'check' -> 'reviewed' ->> 'input_hint', '')))))
                          ELSE t.task END ORDER BY t.n), '[]'::jsonb)
               FROM jsonb_array_elements(x.variant -> 'tasks') WITH ORDINALITY AS t(task, n)))
           ELSE x.variant END ORDER BY x.n)
    FROM jsonb_array_elements(v.variants) WITH ORDINALITY AS x(variant, n))
WHERE jsonb_path_exists(v.variants, '$[*].tasks[*].check.reviewed');

UPDATE team_challenges
SET answer_key = jsonb_build_object('type', 'text', 'pattern', '.*\S.*')
WHERE snapshot -> 'answer' ->> 'reviewed' = 'true';

UPDATE team_challenges
SET snapshot = jsonb_set(snapshot, '{answer}', (snapshot -> 'answer') - 'reviewed' - 'accept_automatically')
WHERE snapshot -> 'answer' ? 'reviewed';

UPDATE event_challenges
SET snapshot = jsonb_set(snapshot, '{answer}', (snapshot -> 'answer') - 'reviewed' - 'accept_automatically')
WHERE snapshot -> 'answer' ? 'reviewed';

UPDATE event_challenges SET task_type = 1 WHERE task_type = 2;

-- An answer that was waiting is stored as not correct with no verdict, so from now on it is an ordinary wrong answer.
DROP VIEW effective_challenge_attempts;

DROP INDEX challenge_attempts_review_idx;
ALTER TABLE challenge_attempts DROP COLUMN reviewed;

CREATE VIEW effective_challenge_attempts AS
SELECT ca.id,
       ca.event_id,
       ca.event_team_id,
       ca.team_challenge_id,
       ca.user_id,
       ca.answer,
       ca.correct AS automatic_correct,
       ca.received_at,
       ca.created_at,
       COALESCE(latest.id, '00000000-0000-0000-0000-000000000000'::uuid) AS decision_id,
       COALESCE(latest.decision, 0) AS decision,
       COALESCE(latest.reason, '')::text AS decision_reason,
       COALESCE(latest.decided_by, '00000000-0000-0000-0000-000000000000'::uuid) AS decided_by,
       COALESCE(latest.decided_at, 'epoch'::timestamptz) AS decided_at,
       CASE COALESCE(latest.decision, 0)
           WHEN 1 THEN TRUE
           WHEN 2 THEN FALSE
           ELSE ca.correct
       END::boolean AS effective_correct,
       (NOT CASE COALESCE(latest.decision, 0)
           WHEN 1 THEN TRUE
           WHEN 2 THEN FALSE
           ELSE ca.correct
       END)::boolean AS judged_wrong
FROM challenge_attempts ca
LEFT JOIN LATERAL (
    SELECT cad.id, cad.decision, cad.reason, cad.decided_by, cad.decided_at
    FROM challenge_attempt_decisions cad
    WHERE cad.challenge_attempt_id = ca.id
    ORDER BY cad.decided_at DESC, cad.id DESC
    LIMIT 1
) latest ON TRUE;
