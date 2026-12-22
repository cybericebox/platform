-- A wrong answer is one that was judged wrong: by the check of a value or by a person. A reviewed answer (a text that a person
-- reads) is none of them while it waits, after it is credited and after it is returned: it is not a wrong answer and never
-- makes a suspicion or a figure of wrong answers. The view carries both facts, so no reader writes the rule again.

CREATE OR REPLACE VIEW effective_challenge_attempts AS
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
       ca.reviewed AS reviewed,
       (NOT ca.reviewed AND NOT CASE COALESCE(latest.decision, 0)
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
