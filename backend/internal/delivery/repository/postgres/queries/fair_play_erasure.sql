-- Fair play: the daily job erases texts and facts once their period is over (migration 0296). Who, what kind, the outcome,
-- the dates and the links stay. Nothing of an open case, of a case with a report still to answer, or of an open report goes.

-- name: EraseFairPlayCaseTexts :execrows
-- One statement: every copy is read from the rows as they were, so the reasons can be matched before they are erased.
WITH batch AS (
    SELECT c.id, c.event_id
    FROM fair_play_cases c
             JOIN events e ON e.id = c.event_id
    WHERE c.status <> 'open'
      AND c.texts_erased_at IS NULL
      AND e.lifecycle_configured
      -- A permanent event (no scheduled end) has nothing to wait for: the period runs from the decision.
      AND ((e.finish_at IS NULL AND COALESCE(c.decided_at, c.updated_at) < sqlc.arg(ended_before)::timestamptz)
        OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
          -- Decided late (at or after the day the texts were due): the team still has some days to read it.
          AND (c.decided_at IS NULL
              OR c.decided_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
              OR c.decided_at < sqlc.arg(decided_before)::timestamptz)))
      AND NOT EXISTS (SELECT 1
                      FROM fair_play_reports r
                      WHERE r.event_id = c.event_id AND r.status = 'open' AND (r.case_id = c.id OR r.opened_case_id = c.id))
    ORDER BY c.id
    LIMIT sqlc.arg(batch_size)
    FOR UPDATE OF c SKIP LOCKED
), decisions AS (
    SELECT b.event_id, d.id, d.reason, d.decided_by, d.decided_at, d.annulled_attempts
    FROM fair_play_case_decisions d
             JOIN batch b ON b.id = d.case_id
), journal AS (
    -- The entries of the case itself, and the entries of what a decision did (an annulled answer, a standing, an exclusion),
    -- which carry the same reason from the same person at the same moment.
    UPDATE event_journal j
        SET reason = ''
        WHERE j.reason <> ''
            AND (EXISTS (SELECT 1 FROM batch b WHERE b.event_id = j.event_id AND j.object_type = 'case' AND j.object_id = b.id)
                OR EXISTS (SELECT 1
                           FROM decisions d
                           WHERE d.event_id = j.event_id
                             AND j.action IN ('attempts.solve_annulled', 'team.suspended', 'team.excluded', 'team.restored',
                                              'participant.excluded', 'participant.restored')
                             AND j.reason = d.reason
                             AND j.actor_id IS NOT DISTINCT FROM d.decided_by
                             AND j.at BETWEEN d.decided_at - interval '1 minute' AND d.decided_at + interval '1 minute'))
), attempt_decisions AS (
    -- The annulment (and its undoing) is written with the moment of the decision of the case.
    UPDATE challenge_attempt_decisions a
        SET reason = ''
        FROM decisions d
        WHERE a.decided_at = d.decided_at
            AND a.decided_by = d.decided_by
            AND a.challenge_attempt_id IN (SELECT unnest(x.annulled_attempts) FROM decisions x WHERE x.event_id = d.event_id)
), case_decisions AS (
    UPDATE fair_play_case_decisions
        SET reason = '', team_message = ''
        WHERE id IN (SELECT id FROM decisions)
), facts AS (
    UPDATE fair_play_case_facts
        SET payload = '{}'::jsonb
        WHERE case_id IN (SELECT id FROM batch)
)
UPDATE fair_play_cases
SET outcome_reason  = '',
    team_message    = '',
    texts_erased_at = sqlc.arg(now)
WHERE id IN (SELECT id FROM batch);

-- name: EraseFairPlayReportTexts :execrows
-- A report is closed when it is answered and no case tied to it is open.
WITH batch AS (
    SELECT r.id, r.event_id
    FROM fair_play_reports r
             JOIN events e ON e.id = r.event_id
    WHERE r.status = 'answered'
      AND (r.body <> '' OR r.answer <> '' OR r.context <> '{}'::jsonb)
      AND e.lifecycle_configured
      AND ((e.finish_at IS NULL AND r.answered_at < sqlc.arg(ended_before)::timestamptz)
        OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
          AND (r.answered_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
              OR r.answered_at < sqlc.arg(decided_before)::timestamptz)))
      AND NOT EXISTS (SELECT 1 FROM fair_play_cases c WHERE c.id IN (r.case_id, r.opened_case_id) AND c.status = 'open')
    ORDER BY r.id
    LIMIT sqlc.arg(batch_size)
    FOR UPDATE OF r SKIP LOCKED
), journal AS (
    -- The journal no longer keeps the answer; entries written before that carry it as their reason.
    UPDATE event_journal j
        SET reason = ''
        FROM batch b
        WHERE j.event_id = b.event_id AND j.object_type = 'report' AND j.object_id = b.id AND j.reason <> ''
)
UPDATE fair_play_reports
SET body = '', answer = '', context = '{}'::jsonb
WHERE id IN (SELECT id FROM batch);

-- name: EraseDeletedAuthorsReportBodies :execrows
-- What a person with a deleted account wrote goes at once when the report is closed, without waiting for the period.
UPDATE fair_play_reports
SET body = ''
WHERE id IN (SELECT r.id
             FROM fair_play_reports r
                      JOIN users u ON u.id = r.author_id
             WHERE u.deleted_at IS NOT NULL
               AND r.body <> ''
               AND r.status = 'answered'
               AND NOT EXISTS (SELECT 1 FROM fair_play_cases c WHERE c.id IN (r.case_id, r.opened_case_id) AND c.status = 'open')
             ORDER BY r.id
             LIMIT sqlc.arg(batch_size)
             FOR UPDATE OF r SKIP LOCKED);

-- name: DeleteOldFairPlayNotifications :execrows
-- The inbox copies of the decisions and answers. A team that still waits for an answer keeps them.
DELETE FROM in_app_notifications
WHERE id IN (SELECT n.id
             FROM in_app_notifications n
                      JOIN events e ON e.id = n.scope_event_id
             WHERE n.notification_type IN ('participant.fair_play.decision', 'participant.fair_play.answer')
               AND e.lifecycle_configured
               AND ((e.finish_at IS NULL AND n.created_at < sqlc.arg(ended_before)::timestamptz)
                 OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
                   AND (n.created_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
                       OR n.created_at < sqlc.arg(decided_before)::timestamptz)))
               AND NOT EXISTS (SELECT 1
                               FROM event_participants p
                                        JOIN fair_play_reports r ON r.event_id = p.event_id AND r.team_id = p.team_id
                               WHERE p.event_id = n.scope_event_id AND p.user_id = n.user_id AND r.status = 'open')
             LIMIT sqlc.arg(batch_size));

-- name: EraseFairPlaySignalMessages :execrows
-- The queued copies of the same messages, and the errors of their delivery, which may quote them.
WITH batch AS (
    SELECT s.id
    FROM signal_outbox s
             JOIN events e ON e.id::text = s.payload ->> 'scope_event_id'
    WHERE s.signal_type IN ('participant.fair_play.decision', 'participant.fair_play.answer')
      AND s.status IN ('completed', 'failed')
      AND s.payload ->> 'message' <> ''
      AND e.lifecycle_configured
      AND ((e.finish_at IS NULL AND s.occurred_at < sqlc.arg(ended_before)::timestamptz)
        OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
          AND (s.occurred_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
              OR s.occurred_at < sqlc.arg(decided_before)::timestamptz)))
    ORDER BY s.id
    LIMIT sqlc.arg(batch_size)
    FOR UPDATE OF s SKIP LOCKED
), errors AS (
    UPDATE signal_hook_executions
        SET last_error = ''
        WHERE signal_id IN (SELECT id FROM batch) AND last_error <> ''
)
UPDATE signal_outbox
SET payload    = jsonb_set(payload, '{message}', '""'::jsonb),
    last_error = ''
WHERE id IN (SELECT id FROM batch);

-- name: EraseSolveReviewNotes :execrows
-- The note of a reviewed solve is the text of a fair play decision: it goes on the same terms. The review, who gave it
-- and when stay.
UPDATE solve_integrity_reviews
SET note = ''
WHERE team_challenge_id IN (SELECT v.team_challenge_id
                            FROM solve_integrity_reviews v
                                     JOIN events e ON e.id = v.event_id
                            WHERE v.note <> ''
                              AND e.lifecycle_configured
                              AND ((e.finish_at IS NULL AND v.reviewed_at < sqlc.arg(ended_before)::timestamptz)
                                  OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
                                      AND (v.reviewed_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
                                          OR v.reviewed_at < sqlc.arg(decided_before)::timestamptz)))
                            ORDER BY v.team_challenge_id
                            LIMIT sqlc.arg(batch_size)
                            FOR UPDATE OF v SKIP LOCKED);

-- name: EraseDismissalNotes :execrows
-- The note of "do not flag such cases" is a text about fair play too: one of an event goes on the same terms as the
-- others, one of a catalog exercise belongs to no event and goes as long after it was written. The dismissal stays.
UPDATE integrity_dismissals
SET note = ''
WHERE id IN (SELECT d.id
             FROM integrity_dismissals d
                      LEFT JOIN events e ON e.id = d.event_id
             WHERE d.note <> ''
               AND ((d.scope = 'exercise' AND d.created_at < sqlc.arg(ended_before)::timestamptz)
                 OR (e.lifecycle_configured
                     AND ((e.finish_at IS NULL AND d.created_at < sqlc.arg(ended_before)::timestamptz)
                         OR (LEAST(e.manual_finished_at, e.finish_at) < sqlc.arg(ended_before)::timestamptz
                             AND (d.created_at < LEAST(e.manual_finished_at, e.finish_at) + sqlc.arg(after_end_seconds)::bigint * interval '1 second'
                                 OR d.created_at < sqlc.arg(decided_before)::timestamptz)))))
             ORDER BY d.id
             LIMIT sqlc.arg(batch_size)
             FOR UPDATE OF d SKIP LOCKED);
