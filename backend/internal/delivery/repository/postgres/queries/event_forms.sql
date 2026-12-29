-- name: GetLatestEventFormVersion :one
SELECT version.*
FROM event_form_versions version
JOIN event_forms form ON form.id = version.form_id
WHERE version.event_id = sqlc.arg(event_id)
  AND form.purpose = 'registration'
ORDER BY version.created_at DESC, version.id DESC
LIMIT 1;

-- name: GetEventFormVersionByID :one
SELECT *
FROM event_form_versions
WHERE id = sqlc.arg(id) AND event_id = sqlc.arg(event_id);

-- name: GetLatestEventFormVersionByFormID :one
SELECT *
FROM event_form_versions
WHERE form_id = sqlc.arg(form_id)
ORDER BY version DESC, id DESC
LIMIT 1;

-- name: CreateInitialEventForm :one
WITH created_form AS (
    INSERT INTO event_forms (id, event_id, title, purpose, enabled, required, created_at, updated_at)
    VALUES (sqlc.arg(form_id), sqlc.arg(event_id), sqlc.arg(title), sqlc.arg(purpose),
            sqlc.arg(enabled), sqlc.arg(required), sqlc.arg(created_at), sqlc.arg(created_at))
)
INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at, require_existing, block_submissions)
VALUES (sqlc.arg(id), sqlc.arg(form_id), sqlc.arg(event_id), sqlc.arg(version), sqlc.arg(enabled), sqlc.arg(required), sqlc.arg(document), sqlc.arg(created_at),
        sqlc.arg(require_existing), sqlc.arg(block_submissions))
RETURNING *;

-- name: ListEventForms :many
SELECT form.*, version.id AS current_version_id, version.version AS current_version,
       version.document AS current_document, version.created_at AS version_created_at,
       EXISTS (SELECT 1
               FROM event_form_answers answer
                        JOIN event_form_versions answered ON answered.id = answer.form_version_id
               WHERE answered.form_id = form.id) AS has_answers
FROM event_forms form
JOIN LATERAL (
    SELECT *
    FROM event_form_versions
    WHERE form_id = form.id
    ORDER BY version DESC, id DESC
    LIMIT 1
) version ON true
WHERE form.event_id = sqlc.arg(event_id)
  AND form.purpose = 'other'
ORDER BY form.created_at ASC, form.id ASC;

-- name: GetEventForm :one
SELECT form.*, version.id AS current_version_id, version.version AS current_version,
       version.document AS current_document, version.created_at AS version_created_at,
       EXISTS (SELECT 1
               FROM event_form_answers answer
                        JOIN event_form_versions answered ON answered.id = answer.form_version_id
               WHERE answered.form_id = form.id) AS has_answers
FROM event_forms form
JOIN LATERAL (
    SELECT *
    FROM event_form_versions
    WHERE form_id = form.id
    ORDER BY version DESC, id DESC
    LIMIT 1
) version ON true
WHERE form.event_id = sqlc.arg(event_id)
  AND form.purpose = 'other'
  AND form.id = sqlc.arg(form_id);

-- name: CreateEventFormVersion :one
INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at, require_existing, block_submissions)
VALUES (sqlc.arg(id), sqlc.arg(form_id), sqlc.arg(event_id), sqlc.arg(version), sqlc.arg(enabled), sqlc.arg(required), sqlc.arg(document), sqlc.arg(created_at),
        sqlc.arg(require_existing), sqlc.arg(block_submissions))
RETURNING *;

-- name: PublishEventFormVersion :one
WITH created_version AS (
    INSERT INTO event_form_versions (id, form_id, event_id, version, enabled, required, document, created_at)
    VALUES (sqlc.arg(id), sqlc.arg(form_id), sqlc.arg(event_id), sqlc.arg(version), sqlc.arg(enabled), sqlc.arg(required), sqlc.arg(document), sqlc.arg(created_at))
    RETURNING *
), updated_form AS (
    UPDATE event_forms
    SET title = sqlc.arg(title),
        enabled = sqlc.arg(enabled),
        required = sqlc.arg(required),
        updated_at = sqlc.arg(updated_at)
    WHERE id = sqlc.arg(form_id) AND event_id = sqlc.arg(event_id)
    RETURNING id
)
SELECT created_version.*
FROM created_version
JOIN updated_form ON true;

-- name: UpdateEventFormSettings :execrows
UPDATE event_forms
SET enabled = sqlc.arg(enabled),
    required = sqlc.arg(required),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(form_id);

-- name: UpdateEventFormTitle :execrows
UPDATE event_forms
SET title = sqlc.arg(title),
    updated_at = sqlc.arg(updated_at)
WHERE event_id = sqlc.arg(event_id)
  AND id = sqlc.arg(form_id);

-- name: GetEventFormAnswer :one
SELECT answer.*
FROM event_form_answers answer
WHERE answer.event_id = sqlc.arg(event_id)
  AND answer.user_id = sqlc.arg(user_id)
  AND answer.form_version_id = sqlc.arg(form_version_id)
  AND answer.team_id = '00000000-0000-0000-0000-000000000000'
LIMIT 1;

-- name: UpsertEventFormAnswer :one
INSERT INTO event_form_answers (event_id, user_id, form_version_id, answers, submitted_at, team_id)
VALUES (sqlc.arg(event_id), sqlc.arg(user_id), sqlc.arg(form_version_id), sqlc.arg(answers), sqlc.arg(submitted_at), sqlc.arg(team_id))
ON CONFLICT (form_version_id, user_id, team_id) DO UPDATE
SET answers = EXCLUDED.answers,
    submitted_at = EXCLUDED.submitted_at
RETURNING *;

-- name: ListEventFormAnswers :many
SELECT answer.*, version.version, version.form_id, version.document,
       TRIM(concat_ws(' ', event_shown_name(answer.event_id, answer.user_id, person.first_name), event_shown_name(answer.event_id, answer.user_id, person.last_name))) AS name,
       person.email
FROM event_form_answers answer
JOIN event_form_versions version ON version.id = answer.form_version_id
JOIN users person ON person.id = answer.user_id
WHERE answer.event_id = sqlc.arg(event_id)
  AND version.form_id = sqlc.arg(form_id)
ORDER BY answer.submitted_at DESC, answer.user_id ASC;

-- name: CreateEventFormAssignment :one
INSERT INTO event_form_assignments (
    id, event_id, form_id, trigger, audience, include_future_participants,
    presentation, dismissible, gates, at, enabled, created_at, updated_at, review,
    deadline_at, after_deadline, blocks_enabled, subject, remind
)
VALUES (
    sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(form_id), sqlc.arg(trigger), sqlc.arg(audience),
    sqlc.arg(include_future_participants), sqlc.arg(presentation), sqlc.arg(dismissible),
    sqlc.arg(gates), sqlc.arg(at), sqlc.arg(enabled), sqlc.arg(created_at), sqlc.arg(updated_at), sqlc.arg(review),
    sqlc.narg(deadline_at), sqlc.arg(after_deadline), sqlc.arg(blocks_enabled), sqlc.arg(subject), sqlc.arg(remind)
)
RETURNING *;

-- name: GetEventFormDelivery :one
SELECT delivery.*
FROM event_form_deliveries delivery
JOIN event_form_versions version ON version.id = delivery.form_version_id
WHERE version.event_id = sqlc.arg(event_id)
  AND version.form_id = sqlc.arg(form_id)
  AND delivery.user_id = sqlc.arg(user_id)
ORDER BY delivery.created_at DESC
LIMIT 1;

-- name: ListEventFormDeliveries :many
-- A page of the deliveries of a form: after the cursor (the time, the person and the version of the last row of the page before),
-- at most limit_val rows (the caller asks for one more than it shows to know whether there is a next page).
SELECT delivery.*
FROM event_form_deliveries delivery
JOIN event_form_versions version ON version.id = delivery.form_version_id
WHERE version.event_id = sqlc.arg(event_id)
  AND version.form_id = sqlc.arg(form_id)
  AND (sqlc.narg(after_created_at)::timestamptz IS NULL
       OR (delivery.created_at, delivery.user_id, delivery.form_version_id)
          > (sqlc.narg(after_created_at)::timestamptz, sqlc.narg(after_user_id)::uuid, sqlc.narg(after_version_id)::uuid))
ORDER BY delivery.created_at ASC, delivery.user_id ASC, delivery.form_version_id ASC
LIMIT sqlc.arg(limit_val)::int;

-- name: ListPendingEventFormDeliveries :many
SELECT delivery.*, form.id AS form_id, form.title, form.enabled AS form_enabled,
       form.required AS form_required, version.version, version.document,
       assignment.deadline_at, assignment.after_deadline, assignment.blocks_enabled
FROM event_form_deliveries delivery
JOIN event_form_versions version ON version.id = delivery.form_version_id
JOIN event_forms form ON form.id = version.form_id
JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
WHERE version.event_id = sqlc.arg(event_id)
  AND delivery.user_id = sqlc.arg(user_id)
  AND delivery.completed_at IS NULL
  AND form.enabled
ORDER BY delivery.created_at ASC, delivery.form_version_id ASC;

-- name: CompleteEventFormDelivery :execrows
-- An answer that needs no check: the delivery is accepted at once.
UPDATE event_form_deliveries
SET completed_at = sqlc.arg(completed_at),
    state        = 'accepted',
    submitted_at = sqlc.arg(completed_at),
    answered_by  = event_form_deliveries.user_id,
    return_reason = NULL,
    team_id      = (SELECT CASE WHEN a.subject = 'team' THEN p.team_id END
                FROM event_form_assignments a,
                     event_form_versions v,
                     event_participants p
                WHERE a.id = event_form_deliveries.assignment_id
                  AND v.id = event_form_deliveries.form_version_id
                  AND p.event_id = v.event_id
                  AND p.user_id = event_form_deliveries.user_id)
WHERE event_form_deliveries.form_version_id = sqlc.arg(form_version_id)
  AND event_form_deliveries.user_id = sqlc.arg(user_id)
  AND completed_at IS NULL;

-- name: LockEventForm :exec
-- Publishing a version and giving a rule are decided on the same form: they take turns.
SELECT id
FROM event_forms
WHERE id = sqlc.arg(form_id)
  AND event_id = sqlc.arg(event_id)
FOR UPDATE;

-- name: ListEventByAnswerAudiences :many
-- The rules that pick people by an answer: which form, which question.
SELECT form.title AS form_title, COALESCE(assignment.audience -> 'answer' ->> 'key', '')::text AS answer_key
FROM event_form_assignments assignment
         JOIN event_forms form ON form.id = assignment.form_id
WHERE assignment.event_id = sqlc.arg(event_id)
  AND assignment.audience ->> 'kind' = 'by_answer'
  AND assignment.deleted_at IS NULL
ORDER BY form.title, assignment.created_at;

-- name: LockEventFormDeliveryGroup :exec
-- Takes the row locks of an answer or a decision: the delivery of the person and, for a requirement of a team, the
-- deliveries of every member of the team, always in the order of user_id, so two writers never wait for each other in a circle.
SELECT d.user_id
FROM event_form_deliveries d
WHERE d.assignment_id = sqlc.arg(assignment_id)
  AND (d.user_id = sqlc.arg(user_id)
    OR (sqlc.arg(for_team)::boolean
        AND EXISTS (SELECT 1
                    FROM event_participants me
                             JOIN event_participants mate ON mate.event_id = me.event_id AND mate.team_id = me.team_id
                    WHERE me.event_id = sqlc.arg(event_id)
                      AND me.user_id = sqlc.arg(user_id)
                      AND me.team_id IS NOT NULL
                      AND mate.user_id = d.user_id)))
ORDER BY d.user_id
FOR UPDATE OF d;

-- name: SubmitEventFormDelivery :execrows
-- An answer that waits for the organizer: it still holds what the form blocks.
UPDATE event_form_deliveries
SET state        = 'submitted',
    answered_by  = event_form_deliveries.user_id,
    submitted_at = sqlc.arg(submitted_at),
    team_id      = (SELECT CASE WHEN a.subject = 'team' THEN p.team_id END
                FROM event_form_assignments a,
                     event_form_versions v,
                     event_participants p
                WHERE a.id = event_form_deliveries.assignment_id
                  AND v.id = event_form_deliveries.form_version_id
                  AND p.event_id = v.event_id
                  AND p.user_id = event_form_deliveries.user_id)
WHERE event_form_deliveries.form_version_id = sqlc.arg(form_version_id)
  AND event_form_deliveries.user_id = sqlc.arg(user_id)
  AND state IN ('pending', 'returned');

-- name: AcceptEventFormDelivery :execrows
UPDATE event_form_deliveries
SET state         = 'accepted',
    completed_at  = sqlc.arg(at),
    reviewed_by   = sqlc.arg(by),
    reviewed_at   = sqlc.arg(at),
    return_reason = NULL,
    team_id       = (SELECT CASE WHEN a.subject = 'team' THEN p.team_id END
                FROM event_form_assignments a,
                     event_form_versions v,
                     event_participants p
                WHERE a.id = event_form_deliveries.assignment_id
                  AND v.id = event_form_deliveries.form_version_id
                  AND p.event_id = v.event_id
                  AND p.user_id = event_form_deliveries.user_id)
WHERE event_form_deliveries.form_version_id = sqlc.arg(form_version_id)
  AND event_form_deliveries.user_id = sqlc.arg(user_id)
  AND state = 'submitted';

-- name: ReturnEventFormDelivery :execrows
UPDATE event_form_deliveries
SET state         = 'returned',
    reviewed_by   = sqlc.arg(by),
    reviewed_at   = sqlc.arg(at),
    return_reason = sqlc.arg(reason),
    team_id       = (SELECT CASE WHEN a.subject = 'team' THEN p.team_id END
                FROM event_form_assignments a,
                     event_form_versions v,
                     event_participants p
                WHERE a.id = event_form_deliveries.assignment_id
                  AND v.id = event_form_deliveries.form_version_id
                  AND p.event_id = v.event_id
                  AND p.user_id = event_form_deliveries.user_id)
WHERE event_form_deliveries.form_version_id = sqlc.arg(form_version_id)
  AND event_form_deliveries.user_id = sqlc.arg(user_id)
  AND state = 'submitted';

-- name: WaiveEventFormDelivery :execrows
UPDATE event_form_deliveries
SET state        = 'waived',
    completed_at = sqlc.arg(at),
    waived_by    = sqlc.arg(by),
    waived_at    = sqlc.arg(at),
    waive_reason = sqlc.arg(reason),
    team_id      = (SELECT CASE WHEN a.subject = 'team' THEN p.team_id END
                FROM event_form_assignments a,
                     event_form_versions v,
                     event_participants p
                WHERE a.id = event_form_deliveries.assignment_id
                  AND v.id = event_form_deliveries.form_version_id
                  AND p.event_id = v.event_id
                  AND p.user_id = event_form_deliveries.user_id)
WHERE event_form_deliveries.form_version_id = sqlc.arg(form_version_id)
  AND event_form_deliveries.user_id = sqlc.arg(user_id)
  AND state IN ('pending', 'submitted', 'returned');

-- name: GetEventFormAssignmentReview :one
SELECT review
FROM event_form_assignments
WHERE id = sqlc.arg(id);

-- name: CreateEventFormDelivery :execrows
INSERT INTO event_form_deliveries (
    form_version_id, user_id, assignment_id, presentation, dismissible, gates, created_at
)
VALUES (
    sqlc.arg(form_version_id), sqlc.arg(user_id), sqlc.arg(assignment_id),
    sqlc.arg(presentation), sqlc.arg(dismissible), sqlc.arg(gates), sqlc.arg(created_at)
)
ON CONFLICT (form_version_id, user_id) DO NOTHING;

-- name: ListEventFormAssignmentsByTrigger :many
SELECT assignment.*
FROM event_form_assignments assignment
JOIN event_forms form ON form.id = assignment.form_id
WHERE assignment.event_id = sqlc.arg(event_id)
  AND assignment.trigger = sqlc.arg(trigger)
  AND assignment.enabled
  AND form.enabled
ORDER BY assignment.created_at ASC, assignment.id ASC;

-- name: ListActiveFutureTimedEventFormAssignments :many
SELECT assignment.*
FROM event_form_assignments assignment
JOIN event_forms form ON form.id = assignment.form_id
WHERE assignment.event_id = sqlc.arg(event_id)
  AND assignment.trigger IN ('at_time', 'manual')
  AND assignment.enabled
  AND assignment.include_future_participants
  AND assignment.materialized_at IS NOT NULL
  AND form.enabled
ORDER BY assignment.created_at ASC, assignment.id ASC;

-- name: ListEventFormRecipientCandidates :many
SELECT participant.user_id, participant.team_id, participant.team_role,
       COALESCE(team.member_count, 0)::int AS team_member_count
FROM event_participants participant
LEFT JOIN event_teams team ON team.id = participant.team_id
WHERE participant.event_id = sqlc.arg(event_id)
  AND participant.status = 2;

-- name: ListDueTimedEventFormAssignmentsForUpdate :many
SELECT assignment.*
FROM event_form_assignments assignment
JOIN event_forms form ON form.id = assignment.form_id
JOIN events event ON event.id = assignment.event_id
WHERE (
        (assignment.trigger = 'at_time' AND assignment.at <= sqlc.arg(now_at))
        OR (
            assignment.trigger = 'event_finished'
            AND COALESCE(event.manual_finished_at, event.finish_at) <= sqlc.arg(now_at)
        )
    )
  AND assignment.enabled
  AND form.enabled
  AND assignment.materialized_at IS NULL
ORDER BY COALESCE(assignment.at, event.manual_finished_at, event.finish_at) ASC, assignment.id ASC
FOR UPDATE OF assignment SKIP LOCKED
LIMIT sqlc.arg(limit_val);

-- name: MarkEventFormAssignmentMaterialized :execrows
UPDATE event_form_assignments
SET materialized_at = sqlc.arg(materialized_at),
    updated_at = sqlc.arg(materialized_at)
WHERE id = sqlc.arg(id)
  AND materialized_at IS NULL;

-- name: HasIncompleteRequiredEventFormDelivery :one
SELECT EXISTS (
    SELECT 1
    FROM event_form_deliveries delivery
    JOIN event_form_versions version ON version.id = delivery.form_version_id
    JOIN event_forms form ON form.id = version.form_id
    JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
    WHERE version.event_id = sqlc.arg(event_id)
      AND delivery.user_id = sqlc.arg(user_id)
      AND delivery.completed_at IS NULL
      AND form.enabled
      AND form.required
      AND version.enabled
      AND assignment.blocks_enabled
      AND (assignment.after_deadline <> 'block' OR now() >= assignment.deadline_at)
      AND delivery.gates ? sqlc.arg(capability)
);

-- name: ListLatestRegistrationAnswersForUsers :many
-- Latest registration-form answer per listed user (moderation list columns).
SELECT DISTINCT ON (answer.user_id) answer.user_id, answer.answers
FROM event_form_answers answer
         JOIN event_form_versions version ON version.id = answer.form_version_id
         JOIN event_forms form ON form.id = version.form_id
WHERE answer.event_id = sqlc.arg(event_id)
  AND form.purpose = 'registration'
  AND answer.user_id = ANY (sqlc.arg(user_ids)::uuid[])
ORDER BY answer.user_id, answer.submitted_at DESC;

-- name: ListIncompleteRequiredEventFormGates :many
-- The required, enabled forms the person has not completed, with the capabilities each one blocks (the same rule as
-- HasIncompleteRequiredEventFormDelivery, for every capability at once).
SELECT form.id AS form_id, form.title, delivery.gates
FROM event_form_deliveries delivery
         JOIN event_form_versions version ON version.id = delivery.form_version_id
         JOIN event_forms form ON form.id = version.form_id
         JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
WHERE version.event_id = sqlc.arg(event_id)
  AND delivery.user_id = sqlc.arg(user_id)
  AND delivery.completed_at IS NULL
  AND form.enabled
  AND form.required
  AND version.enabled
  AND assignment.blocks_enabled
  AND (assignment.after_deadline <> 'block' OR now() >= assignment.deadline_at)
  AND jsonb_array_length(delivery.gates) > 0;

-- name: ListEventFormAssignmentsOfForm :many
SELECT assignment.*
FROM event_form_assignments assignment
WHERE assignment.event_id = sqlc.arg(event_id)
  AND assignment.form_id = sqlc.arg(form_id)
  AND assignment.deleted_at IS NULL
ORDER BY assignment.created_at ASC, assignment.id ASC;

-- name: GetEventFormAssignmentOfForm :one
SELECT assignment.*
FROM event_form_assignments assignment
WHERE assignment.id = sqlc.arg(id)
  AND assignment.event_id = sqlc.arg(event_id)
  AND assignment.form_id = sqlc.arg(form_id)
  AND assignment.deleted_at IS NULL;

-- name: CountEventFormAssignmentImpact :one
-- Who the requirement would stop if it blocked now: the admitted people whose delivery still holds, and their teams.
SELECT count(*)::int AS people,
       count(DISTINCT participant.team_id)::int AS teams
FROM event_form_deliveries delivery
JOIN event_form_versions version ON version.id = delivery.form_version_id
JOIN event_participants participant ON participant.event_id = version.event_id AND participant.user_id = delivery.user_id
WHERE delivery.assignment_id = sqlc.arg(assignment_id)
  AND delivery.completed_at IS NULL
  AND participant.status = 2;

-- name: SetEventFormAssignmentBlocks :execrows
UPDATE event_form_assignments
SET blocks_enabled = sqlc.arg(blocks_enabled),
    updated_at     = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND form_id = sqlc.arg(form_id)
  AND deleted_at IS NULL;

-- name: LockEventFormAssignmentDeliveries :exec
-- Takes the row locks of every delivery of a rule, in the order of user_id (the order an answer takes them in), so a deletion
-- and an answer take turns.
SELECT d.user_id
FROM event_form_deliveries d
WHERE d.assignment_id = sqlc.arg(assignment_id)
ORDER BY d.user_id
FOR UPDATE OF d;

-- name: DeleteEventFormAssignment :execrows
-- The rule is gone: nothing new comes from it and nothing it delivered holds anybody.
UPDATE event_form_assignments
SET deleted_at = sqlc.arg(at),
    enabled    = false,
    updated_at = sqlc.arg(at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND form_id = sqlc.arg(form_id)
  AND deleted_at IS NULL;

-- name: WithdrawEventFormAssignmentDeliveries :execrows
-- The deliveries of a deleted rule nobody has answered. Those with an answer stay.
DELETE
FROM event_form_deliveries
WHERE assignment_id = sqlc.arg(assignment_id)
  AND state = 'pending';

-- name: SettleSupersededEventFormDeliveries :execrows
-- A person who has finished a newer version of a form is finished with the older ones: they could not answer them any more
-- (an answer goes to the newest delivery) and nothing else would ever let them go.
UPDATE event_form_deliveries older
SET state         = 'accepted',
    completed_at  = sqlc.arg(at),
    return_reason = NULL
FROM event_form_versions older_version,
     event_form_versions kept_version,
     event_form_deliveries kept
WHERE older_version.id = older.form_version_id
  AND kept_version.id = sqlc.arg(kept_version_id)
  AND kept.form_version_id = kept_version.id
  AND kept.user_id = older.user_id
  AND kept.completed_at IS NOT NULL
  AND older_version.form_id = kept_version.form_id
  AND older_version.version < kept_version.version
  AND older.completed_at IS NULL;

-- name: IsEventFormAssignmentLive :one
SELECT (deleted_at IS NULL)::boolean AS live
FROM event_form_assignments
WHERE id = sqlc.arg(id);

-- name: ListEventRegistrationSensitiveKeys :many
-- The keys of the sensitive questions of every version of the registration form of the event.
SELECT DISTINCT unnest(event_sensitive_keys(version.document))::text AS key
FROM event_form_versions version
JOIN event_forms form ON form.id = version.form_id
WHERE version.event_id = sqlc.arg(event_id)
  AND form.purpose = 'registration';

-- name: ListEventTeamSensitiveKeys :many
SELECT unnest(event_sensitive_keys(document))::text AS key
FROM event_team_field_configs
WHERE event_id = sqlc.arg(event_id);

-- name: ListEventFormSensitiveKeys :many
-- The keys of the sensitive questions of every version of one form.
SELECT DISTINCT unnest(event_sensitive_keys(version.document))::text AS key
FROM event_form_versions version
WHERE version.form_id = sqlc.arg(form_id);

-- name: GetEventFormAssignmentSubject :one
SELECT subject
FROM event_form_assignments
WHERE id = sqlc.arg(id);

-- name: PropagateEventFormDeliveryToTeam :execrows
-- A requirement of a team as a whole: what happened to the delivery of one member (an answer, a decision) happens to the
-- deliveries of the other members of the same team.
UPDATE event_form_deliveries d
SET state         = s.state,
    submitted_at  = s.submitted_at,
    completed_at  = s.completed_at,
    reviewed_by   = s.reviewed_by,
    reviewed_at   = s.reviewed_at,
    return_reason = s.return_reason,
    waived_by     = s.waived_by,
    waived_at     = s.waived_at,
    waive_reason  = s.waive_reason,
    answered_by   = COALESCE(s.answered_by, s.user_id),
    team_id       = s.team_id
FROM event_form_deliveries s
         JOIN event_form_versions v ON v.id = s.form_version_id
         JOIN event_participants sp ON sp.event_id = v.event_id AND sp.user_id = s.user_id AND sp.team_id IS NOT NULL
WHERE s.form_version_id = sqlc.arg(form_version_id)
  AND s.user_id = sqlc.arg(user_id)
  AND d.form_version_id = s.form_version_id
  AND d.assignment_id = s.assignment_id
  AND d.user_id <> s.user_id
  -- what the team has settled is not taken back by an answer that comes later from a member who did not have it
  AND (d.completed_at IS NULL OR s.completed_at IS NOT NULL)
  AND EXISTS (SELECT 1
              FROM event_participants dp
              WHERE dp.event_id = sp.event_id
                AND dp.user_id = d.user_id
                AND dp.team_id = sp.team_id);

-- name: SyncEventFormDeliveryFromTeam :execrows
-- A member who joins a team that has already answered a requirement of the team gets its state.
UPDATE event_form_deliveries d
SET state         = s.state,
    submitted_at  = s.submitted_at,
    completed_at  = s.completed_at,
    reviewed_by   = s.reviewed_by,
    reviewed_at   = s.reviewed_at,
    return_reason = s.return_reason,
    waived_by     = s.waived_by,
    waived_at     = s.waived_at,
    waive_reason  = s.waive_reason,
    answered_by   = COALESCE(s.answered_by, s.user_id),
    team_id       = s.team_id
FROM event_form_deliveries s
         JOIN event_form_versions v ON v.id = s.form_version_id
         JOIN event_participants sp ON sp.event_id = v.event_id AND sp.user_id = s.user_id AND sp.team_id IS NOT NULL
         JOIN event_participants dp ON dp.event_id = sp.event_id AND dp.team_id = sp.team_id AND dp.user_id = sqlc.arg(user_id)
WHERE d.form_version_id = sqlc.arg(form_version_id)
  AND d.user_id = sqlc.arg(user_id)
  AND s.form_version_id = d.form_version_id
  AND s.assignment_id = d.assignment_id
  AND s.user_id <> d.user_id
  AND s.team_id = dp.team_id
  AND s.state <> 'pending'
  AND d.state = 'pending';

-- name: ClaimNearRequirementReminders :many
-- The deliveries whose deadline is within the window, of requirements that ask for reminders, nobody has answered (an answer
-- that waits for a check is not written to): each is marked at once, so a delivery is reminded once.
WITH due AS (SELECT delivery.form_version_id, delivery.user_id, version.event_id, form.title AS form_title, assignment.deadline_at
             FROM event_form_deliveries delivery
                      JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
                      JOIN event_form_versions version ON version.id = delivery.form_version_id
                      JOIN event_forms form ON form.id = version.form_id AND form.enabled
                      JOIN events event ON event.id = version.event_id
                      JOIN event_participants participant
                           ON participant.event_id = version.event_id AND participant.user_id = delivery.user_id AND participant.status = 2
             WHERE assignment.remind
               AND assignment.deadline_at IS NOT NULL
               AND assignment.deadline_at > sqlc.arg(now_at)
               AND assignment.deadline_at <= sqlc.arg(now_at)::timestamptz + make_interval(secs => sqlc.arg(window_seconds)::int)
               AND delivery.state IN ('pending', 'returned')
               AND delivery.near_reminded_at IS NULL
               AND COALESCE(event.manual_finished_at, event.finish_at, 'infinity'::timestamptz) > sqlc.arg(now_at)
             ORDER BY delivery.form_version_id, delivery.user_id
             LIMIT sqlc.arg(limit_val)
                 FOR UPDATE OF delivery SKIP LOCKED)
UPDATE event_form_deliveries delivery
SET near_reminded_at = sqlc.arg(now_at)
FROM due
WHERE delivery.form_version_id = due.form_version_id
  AND delivery.user_id = due.user_id
RETURNING delivery.user_id, due.event_id, due.form_title, due.deadline_at;

-- name: ClaimOverdueRequirementReminders :many
-- The same for the deliveries whose deadline has passed, while the event still runs.
WITH due AS (SELECT delivery.form_version_id, delivery.user_id, version.event_id, form.title AS form_title, assignment.deadline_at
             FROM event_form_deliveries delivery
                      JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
                      JOIN event_form_versions version ON version.id = delivery.form_version_id
                      JOIN event_forms form ON form.id = version.form_id AND form.enabled
                      JOIN events event ON event.id = version.event_id
                      JOIN event_participants participant
                           ON participant.event_id = version.event_id AND participant.user_id = delivery.user_id AND participant.status = 2
             WHERE assignment.remind
               AND assignment.deadline_at IS NOT NULL
               AND assignment.deadline_at <= sqlc.arg(now_at)
               AND delivery.state IN ('pending', 'returned')
               AND delivery.overdue_reminded_at IS NULL
               AND COALESCE(event.manual_finished_at, event.finish_at, 'infinity'::timestamptz) > sqlc.arg(now_at)
             ORDER BY delivery.form_version_id, delivery.user_id
             LIMIT sqlc.arg(limit_val)
                 FOR UPDATE OF delivery SKIP LOCKED)
UPDATE event_form_deliveries delivery
SET overdue_reminded_at = sqlc.arg(now_at)
FROM due
WHERE delivery.form_version_id = due.form_version_id
  AND delivery.user_id = due.user_id
RETURNING delivery.user_id, due.event_id, due.form_title, due.deadline_at;

-- name: ClaimManualRequirementReminders :many
-- The reminder an organiser sends by hand: the people of one rule who have not answered, not reminded within the interval.
WITH due AS (SELECT delivery.form_version_id, delivery.user_id, version.event_id, form.title AS form_title, assignment.deadline_at
             FROM event_form_deliveries delivery
                      JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
                      JOIN event_form_versions version ON version.id = delivery.form_version_id
                      JOIN event_forms form ON form.id = version.form_id AND form.enabled
                      JOIN event_participants participant
                           ON participant.event_id = version.event_id AND participant.user_id = delivery.user_id AND participant.status = 2
             WHERE assignment.id = sqlc.arg(assignment_id)
               AND delivery.state IN ('pending', 'returned')
               AND (delivery.reminded_at IS NULL OR delivery.reminded_at <= sqlc.arg(now_at)::timestamptz - make_interval(secs => sqlc.arg(interval_seconds)::int))
             ORDER BY delivery.form_version_id, delivery.user_id
                 FOR UPDATE OF delivery)
UPDATE event_form_deliveries delivery
SET reminded_at = sqlc.arg(now_at)
FROM due
WHERE delivery.form_version_id = due.form_version_id
  AND delivery.user_id = due.user_id
RETURNING delivery.user_id, due.event_id, due.form_title, due.deadline_at;

-- name: SetEventFormAssignmentRemind :execrows
UPDATE event_form_assignments
SET remind     = sqlc.arg(remind),
    updated_at = sqlc.arg(updated_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND form_id = sqlc.arg(form_id)
  AND deleted_at IS NULL;

-- name: ListEventFormWaitingChecks :many
-- The answers that wait for an organiser, per form: a person for a requirement of a person, a team once for a requirement of a
-- team. The oldest says how long the longest has waited.
SELECT version.form_id,
       form.title::text                    AS title,
       count(DISTINCT CASE
                          WHEN assignment.subject = 'team' AND participant.team_id IS NOT NULL
                              THEN assignment.id::text || ':' || participant.team_id::text
                          ELSE delivery.form_version_id::text || ':' || delivery.user_id::text
           END)::int                       AS waiting,
       min(delivery.submitted_at)::timestamptz AS oldest_since
FROM event_form_deliveries delivery
         JOIN event_form_versions version ON version.id = delivery.form_version_id
         JOIN event_forms form ON form.id = version.form_id
         JOIN event_form_assignments assignment ON assignment.id = delivery.assignment_id AND assignment.deleted_at IS NULL
         JOIN event_participants participant
              ON participant.event_id = version.event_id AND participant.user_id = delivery.user_id AND participant.status = 2
WHERE version.event_id = sqlc.arg(event_id)
  AND delivery.state = 'submitted'
GROUP BY version.form_id, form.title;

-- name: GetEventFormUserTeam :one
-- The team a person is in now (null: none), the team an answer to a requirement of a team is written for.
SELECT team_id
FROM event_participants
WHERE event_id = sqlc.arg(event_id)
  AND user_id = sqlc.arg(user_id);

-- name: ListEventFormPassedSubjects :many
-- The people who are at a given stage of the registration of the event: the ones a rule made now reaches at once.
SELECT user_id
FROM event_participants
WHERE event_id = sqlc.arg(event_id)
  AND status = ANY (sqlc.arg(statuses)::int[])
ORDER BY user_id;

-- name: LockEventFormDeliveries :many
-- Takes every delivery of the form in the order the writers of an answer take them: an answer under way is finished first
-- and seen, a later one waits and finds the form gone.
SELECT delivery.user_id
FROM event_form_deliveries delivery
         JOIN event_form_versions version ON version.id = delivery.form_version_id
WHERE version.event_id = sqlc.arg(event_id)
  AND version.form_id = sqlc.arg(form_id)
ORDER BY delivery.assignment_id, delivery.user_id
FOR UPDATE OF delivery;

-- name: DeleteEventForm :execrows
-- A form goes only while nobody has answered it; its versions, rules, deliveries and unsent files go with it.
DELETE
FROM event_forms form
WHERE form.id = sqlc.arg(form_id)
  AND form.event_id = sqlc.arg(event_id)
  AND form.purpose = 'other'
  AND NOT EXISTS (SELECT 1
                  FROM event_form_answers answer
                           JOIN event_form_versions version ON version.id = answer.form_version_id
                  WHERE version.form_id = form.id);
