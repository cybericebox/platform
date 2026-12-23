-- Labels for the ids a page of the event journal shows. The journal keeps ids only; the labels are read when a page is read, in one
-- statement for every kind. A deleted object has no row and so no label. People are named only when the caller may see them
-- (with_people) and only if they are in this event.

-- name: ListEventJournalLabels :many
-- People are named from access_granted, not access_holdings, on purpose: the journal keeps the name of a person who
-- was blocked after they acted.
SELECT 'team'::text AS kind, t.id::uuid AS id, event_team_public_name(t.individual, t.event_id, t.captain_id, t.name)::text AS label
FROM event_teams t
WHERE t.event_id = sqlc.arg(event_id) AND t.id = ANY (sqlc.arg(team_ids)::uuid[])
UNION ALL
SELECT 'challenge', c.id, COALESCE(c.snapshot ->> 'name', '')::text
FROM event_challenges c
         JOIN event_exercises ee ON ee.id = c.event_exercise_id
WHERE ee.event_id = sqlc.arg(event_id) AND c.id = ANY (sqlc.arg(challenge_ids)::uuid[])
UNION ALL
SELECT 'task', ee.id, v.name::text
FROM event_exercises ee
         JOIN exercise_versions v ON v.id = ee.exercise_version_id
WHERE ee.event_id = sqlc.arg(event_id) AND ee.id = ANY (sqlc.arg(task_ids)::uuid[])
UNION ALL
SELECT 'page', p.id, p.title::text
FROM event_pages p
WHERE p.event_id = sqlc.arg(event_id) AND p.id = ANY (sqlc.arg(page_ids)::uuid[])
UNION ALL
SELECT 'stage', s.id, s.name::text
FROM event_stages s
WHERE s.event_id = sqlc.arg(event_id) AND s.id = ANY (sqlc.arg(stage_ids)::uuid[])
UNION ALL
SELECT 'form', f.id, f.title::text
FROM event_forms f
WHERE f.event_id = sqlc.arg(event_id) AND f.id = ANY (sqlc.arg(form_ids)::uuid[])
UNION ALL
SELECT 'person', u.id, concat_ws(' ', u.first_name, u.last_name)::text
FROM users u
WHERE sqlc.arg(with_people)::boolean
  AND u.id = ANY (sqlc.arg(person_ids)::uuid[])
  AND (EXISTS (SELECT 1 FROM event_participants p WHERE p.event_id = sqlc.arg(event_id) AND p.user_id = u.id)
    OR EXISTS (SELECT 1 FROM access_granted h WHERE h.event_id = sqlc.arg(event_id)::uuid AND h.user_id = u.id));
