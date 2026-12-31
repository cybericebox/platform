-- name: CreateEventExercise :one
INSERT INTO event_exercises (id, event_id, exercise_id, exercise_version_id, variant_mode, fixed_variant_index, revision, status,
                            replaces_event_exercise_id, created_at, created_by, open_mode)
VALUES (sqlc.arg(id), sqlc.arg(event_id), sqlc.arg(exercise_id), sqlc.arg(exercise_version_id), sqlc.arg(variant_mode),
        sqlc.arg(fixed_variant_index), sqlc.arg(revision), sqlc.arg(status), sqlc.arg(replaces_event_exercise_id),
        sqlc.arg(created_at), sqlc.arg(created_by), sqlc.arg(open_mode))
RETURNING *;

-- name: GetEventExerciseByID :one
SELECT *
FROM event_exercises
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: SupersedeEventExercise :execrows
UPDATE event_exercises
SET status = 1,
    superseded_at = sqlc.arg(superseded_at)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0;

-- name: ListEventExercises :many
SELECT *
FROM event_exercises
WHERE event_id = sqlc.arg(event_id)
ORDER BY created_at ASC, id ASC;

-- name: UpdateEventExerciseSource :one
-- In-place switch of the pinned source (update / fork / revert): the row and
-- its board challenges stay, the revision counts the switches.
UPDATE event_exercises
SET exercise_id         = sqlc.arg(exercise_id),
    exercise_version_id = sqlc.arg(exercise_version_id),
    revision            = revision + 1
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0
RETURNING *;

-- name: DetachEventExercise :execrows
UPDATE event_exercises
SET status      = 2,
    detached_at = sqlc.arg(detached_at),
    detached_by = sqlc.narg(detached_by)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0;

-- name: DeleteEventExercise :execrows
DELETE
FROM event_exercises
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id);

-- name: EventExerciseHasAttempts :one
SELECT EXISTS (SELECT 1
               FROM challenge_attempts attempt
               JOIN team_challenges tc ON tc.id = attempt.team_challenge_id
               JOIN event_challenges ec ON ec.id = tc.event_challenge_id
               WHERE ec.event_exercise_id = sqlc.arg(event_exercise_id))::boolean;

-- name: EventHasActiveExerciseFamily :one
-- Whether an active attachment of the event already uses the exercise, a fork
-- of it, or the source it was forked from.
SELECT EXISTS (SELECT 1
               FROM event_exercises ee
               JOIN exercises attached ON attached.id = ee.exercise_id
               JOIN exercises candidate ON candidate.id = sqlc.arg(exercise_id)
               WHERE ee.event_id = sqlc.arg(event_id)
                 AND ee.status = 0
                 AND (attached.id = candidate.id
                   OR attached.forked_from_exercise_id = candidate.id
                   OR candidate.forked_from_exercise_id = attached.id))::boolean;

-- name: EventPinsExerciseVersion :one
-- Whether an attachment the event holds now pins exactly this version of exactly this exercise. No relative counts: a
-- fork, a source or another version is another content.
SELECT EXISTS (SELECT 1
               FROM event_exercises ee
               WHERE ee.event_id = sqlc.arg(event_id)
                 AND ee.status = 0
                 AND ee.detached_at IS NULL
                 AND ee.exercise_id = sqlc.arg(exercise_id)
                 AND ee.exercise_version_id = sqlc.arg(exercise_version_id))::boolean;

-- name: FindEventFork :one
-- The event's own, active fork of a source exercise (reused by "fork").
SELECT *
FROM exercises
WHERE scope = 1
  AND owner_event_id = sqlc.arg(event_id)
  AND forked_from_exercise_id = sqlc.arg(source_exercise_id)
  AND archived_at IS NULL
  AND published_version_id IS NOT NULL
ORDER BY created_at DESC
LIMIT 1;

-- name: ListEventExerciseDetails :many
-- The event's attachments with everything the manage list shows, in one
-- query: names, scope, catalog version numbers (ordinal among published
-- versions), newer versions, fork source, infrastructure, counts.
SELECT ee.id, ee.event_id, ee.exercise_id, ee.exercise_version_id, ee.variant_mode, ee.fixed_variant_index,
       ee.revision, ee.status, ee.replaces_event_exercise_id, ee.superseded_at, ee.detached_at, ee.created_at, ee.stage_id,
       ee.sort_order, ee.open_mode, ee.open_at, ee.close_at, ee.opened_at, ee.open_after_seconds, ee.close_after_seconds,
       ee.shown_before_open, ee.kept_after_close,
       COALESCE(event_exercise_shown_at(ee.event_id, ee.stage_id, ee.open_mode, ee.open_at, ee.open_after_seconds, ee.opened_at), 'epoch')::timestamptz AS shown_at,
       -- A link to a big task that left the event is dead: it is not read (and blocks nothing).
       COALESCE(ARRAY(SELECT a.after_id FROM event_exercise_after a
                                                 JOIN event_exercises earlier ON earlier.id = a.after_id AND earlier.status <> 2
                      WHERE a.event_exercise_id = ee.id ORDER BY a.after_id), '{}')::uuid[] AS after_ids,
       pinned.narrative AS narrative,
       pinned.name::text AS exercise_name,
       ex.scope,
       -- The pinned version's categories (catalog tags), for the event's task statistics.
       COALESCE(pinned.tags, '{}')::text[] AS exercise_tags,
       -- With the name and the tags, what the generated cover of the module is chosen from.
       COALESCE(pinned.description, '')::text AS exercise_description,
       -- The version the attachment can move to: what whoever connected the module may take now.
       COALESCE(latest.id, ee.exercise_version_id)::uuid AS latest_version_id,
       -- Who connected the module, and whether they have lost the use of it: the attachment keeps working, but it can
       -- no longer be updated or copied by them.
       ee.created_by AS attached_by,
       COALESCE((SELECT btrim(concat_ws(' ', u.first_name, u.last_name)) FROM users u WHERE u.id = ee.created_by), '')::text AS attached_by_name,
       (ex.scope = 0 AND ee.status = 0 AND ee.created_by IS NOT NULL
           AND NOT exercise_usable_by(ee.exercise_id, ee.created_by, ee.event_id))::boolean AS access_lost,
       ex.forked_from_exercise_id,
       ex.forked_from_version_id,
       (SELECT count(*) FROM exercise_versions v
        WHERE v.exercise_id = ee.exercise_id AND v.published_at IS NOT NULL
          AND v.published_at <= COALESCE(pinned.published_at, 'infinity'::timestamptz))::integer AS version_number,
       (SELECT count(*) FROM exercise_versions v
        WHERE v.exercise_id = ee.exercise_id AND v.published_at IS NOT NULL
          AND v.published_at <= COALESCE(latest.published_at, pinned.published_at, 'infinity'::timestamptz))::integer AS latest_version_number,
       COALESCE(source_pinned.name, source.name, '')::text AS source_name,
       source_latest.id AS source_latest_version_id,
       (SELECT count(*) FROM exercise_versions v
        WHERE v.exercise_id = ex.forked_from_exercise_id AND v.published_at IS NOT NULL
          AND v.published_at <= COALESCE(source_pinned.published_at, 'infinity'::timestamptz))::integer AS source_version_number,
       (SELECT count(*) FROM exercise_versions v
        WHERE v.exercise_id = ex.forked_from_exercise_id AND v.published_at IS NOT NULL
          AND v.published_at <= COALESCE(source_latest.published_at, 'infinity'::timestamptz))::integer AS source_latest_version_number,
       exercise_variants_have_infrastructure(pinned.variants)::boolean AS infrastructure,
       CASE WHEN jsonb_typeof(pinned.variants) = 'array' THEN jsonb_array_length(pinned.variants) ELSE 0 END::integer AS variant_count,
       -- The PINNED version, as the catalog shows a version: the average difficulty (NULL scans badly, hence the
       -- flag), whether there is a variant, and the subtask names in order, of the fixed variant of a fixed
       -- attachment, else of the first one (every variant has the same subtasks at the same levels).
       (pinned.avg_difficulty IS NOT NULL)::boolean AS has_avg_difficulty,
       COALESCE(pinned.avg_difficulty, 0)::float8 AS avg_difficulty,
       (jsonb_typeof(pinned.variants -> 0) = 'object')::boolean AS has_task_count,
       COALESCE(ARRAY(SELECT COALESCE(task.value ->> 'name', '')
                      FROM jsonb_array_elements(CASE
                                                    WHEN jsonb_typeof(pinned.variants -> CASE WHEN ee.variant_mode = 1 THEN COALESCE(ee.fixed_variant_index, 0) ELSE 0 END -> 'tasks') = 'array'
                                                        THEN pinned.variants -> CASE WHEN ee.variant_mode = 1 THEN COALESCE(ee.fixed_variant_index, 0) ELSE 0 END -> 'tasks'
                                                    ELSE '[]'::jsonb END) WITH ORDINALITY AS task(value, position)
                      ORDER BY task.position), '{}')::text[] AS task_names,
       (SELECT count(*) FROM event_challenges ec WHERE ec.event_exercise_id = ee.id)::integer AS challenge_count,
       (SELECT count(*) FROM event_challenges ec WHERE ec.event_exercise_id = ee.id AND ec.published)::integer AS published_count,
       EXISTS (SELECT 1
               FROM challenge_attempts attempt
               JOIN team_challenges tc ON tc.id = attempt.team_challenge_id
               JOIN event_challenges ec ON ec.id = tc.event_challenge_id
               WHERE ec.event_exercise_id = ee.id)::boolean AS has_attempts
FROM event_exercises ee
JOIN exercises ex ON ex.id = ee.exercise_id
JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
LEFT JOIN exercises source ON source.id = ex.forked_from_exercise_id
LEFT JOIN exercise_versions source_pinned ON source_pinned.id = ex.forked_from_version_id
-- What whoever connected the module (and its source) may take now. Without that person only the event's own module
-- follows its latest version; a module of the catalog moves to the accepted one of "all events", if it has one.
LEFT JOIN exercise_versions latest ON latest.id = exercise_usable_version(ee.exercise_id, ee.created_by, ee.event_id)
LEFT JOIN exercise_versions source_latest ON source_latest.id = exercise_usable_version(source.id, ee.created_by, ee.event_id)
WHERE ee.event_id = sqlc.arg(event_id)
ORDER BY ee.created_at ASC, ee.id ASC;

-- name: CountEventInfrastructureExercises :one
-- Active attachments whose pinned set has a lab topology: they block turning
-- the event's infrastructure off.
SELECT count(*)::integer
FROM event_exercises ee
JOIN exercise_versions pinned ON pinned.id = ee.exercise_version_id
WHERE ee.event_id = sqlc.arg(event_id)
  AND ee.status = 0
  AND exercise_variants_have_infrastructure(pinned.variants);

-- name: ListEventCatalog :many
-- Published exercises an event may attach: its own and the catalog entries
-- available to it. attached: the event already uses it or its fork family.
SELECT ex.id, published.name, published.description, published.tags, ex.scope, published.id::uuid AS published_version_id,
       COALESCE(exercise_variants_have_infrastructure(published.variants), false)::boolean AS infrastructure,
       COALESCE(NULLIF(exercise_version_fit(published.id), 'mixed'), '')::text AS fit,
       exercise_version_without_flag(published.id)::integer AS without_flag,
       COALESCE((SELECT jsonb_path_query_first(v.variants, '$[0].tasks[*] ? (exists(@.check.state ? (@.type() == "object"))).name') #>> '{}'
                 FROM exercise_versions v WHERE v.id = published.id), '')::text AS state_task,
       -- The published version's first variant, as the catalog table shows it: the average difficulty (NULL scans
       -- badly, hence the flag), the subtask count (NULL without a variant) and the subtask names in order.
       (published.avg_difficulty IS NOT NULL)::boolean AS has_avg_difficulty,
       COALESCE(published.avg_difficulty, 0)::float8 AS avg_difficulty,
       (jsonb_typeof(published.variants -> 0) = 'object')::boolean AS has_task_count,
       COALESCE(ARRAY(SELECT COALESCE(task.value ->> 'name', '')
                      FROM jsonb_array_elements(CASE
                                                    WHEN jsonb_typeof(published.variants -> 0 -> 'tasks') = 'array'
                                                        THEN published.variants -> 0 -> 'tasks'
                                                    ELSE '[]'::jsonb END) WITH ORDINALITY AS task(value, position)
                      ORDER BY task.position), '{}')::text[] AS task_names,
       EXISTS (SELECT 1
               FROM event_exercises ee
               JOIN exercises attached ON attached.id = ee.exercise_id
               WHERE ee.event_id = sqlc.arg(event_id)
                 AND ee.status = 0
                 AND (attached.id = ex.id OR attached.forked_from_exercise_id = ex.id
                   OR ex.forked_from_exercise_id = attached.id))::boolean AS attached,
       -- How many exercises match the filters before the LIMIT, and how many the event may attach at all.
       (count(*) OVER ())::integer AS matched_count,
       (SELECT count(*)
        FROM exercises avail
        WHERE avail.published_version_id IS NOT NULL
          AND avail.archived_at IS NULL
          AND exercise_usable_by(avail.id, sqlc.arg(viewer_id)::uuid, sqlc.arg(event_id)))::integer AS available_count,
       -- Where the module (with its forks, source and proposed copy) was already shown: in how many other events
       -- that started while it was connected, when the latest of them started, and the names of those the viewer is
       -- in the team of. Nobody else learns which events they were.
       shown.shown_count, shown.last_shown_at, shown.shown_event_names
FROM exercises ex
JOIN exercise_versions published
     ON published.id = exercise_usable_version(ex.id, sqlc.arg(viewer_id)::uuid, sqlc.arg(event_id))
CROSS JOIN LATERAL (
    SELECT count(*)::integer AS shown_count,
           COALESCE(max(ev.start_at), 'epoch'::timestamptz)::timestamptz AS last_shown_at,
           COALESCE(array_agg(COALESCE(NULLIF(ev.internal_name, ''), ev.name) ORDER BY ev.start_at DESC, ev.id)
                        FILTER (WHERE EXISTS (SELECT 1
                                              FROM access_granted member
                                              WHERE member.event_id = ev.id
                                                AND member.user_id = sqlc.arg(viewer_id))), '{}')::text[] AS shown_event_names
    FROM events ev
    WHERE ev.id <> sqlc.arg(event_id)
      AND ev.start_at <= now()
      AND EXISTS (SELECT 1
                  FROM event_exercises ee
                  JOIN exercises used ON used.id = ee.exercise_id
                  WHERE ee.event_id = ev.id
                    AND (ee.detached_at IS NULL OR ee.detached_at > ev.start_at)
                    AND (used.id = ex.id
                      OR used.forked_from_exercise_id = ex.id
                      OR ex.forked_from_exercise_id = used.id
                      OR EXISTS (SELECT 1
                                 FROM exercise_proposals p
                                 WHERE p.catalog_exercise_id = ex.id
                                   AND p.exercise_id = used.id)))
    ) AS shown
WHERE ex.published_version_id IS NOT NULL
  AND ex.archived_at IS NULL
  AND exercise_usable_by(ex.id, sqlc.arg(viewer_id)::uuid, sqlc.arg(event_id))
  AND (sqlc.arg(search)::text = '' OR published.name ILIKE '%' || sqlc.arg(search)::text || '%'
    OR published.description ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (sqlc.arg(infrastructure)::text = ''
    OR COALESCE(exercise_variants_have_infrastructure(published.variants), false) = (sqlc.arg(infrastructure)::text = 'yes'))
  AND (sqlc.arg(fit)::text = '' OR exercise_version_fit(published.id) = sqlc.arg(fit)::text)
  AND (coalesce(cardinality(sqlc.arg(tags)::text[]), 0) = 0 OR published.tags && sqlc.arg(tags)::text[])
  -- difficulties: the rounded average level 1..5 (as the catalog filter rounds it), 0 for a set without one; any of
  -- them (union); empty means no difficulty filter.
  AND (coalesce(cardinality(sqlc.arg(difficulties)::int[]), 0) = 0
    OR COALESCE(round(published.avg_difficulty)::int, 0) = ANY (sqlc.arg(difficulties)::int[]))
  -- attached: yes or no keeps only the exercises the event already uses (or not); '' keeps both.
  AND (sqlc.arg(attached)::text = ''
    OR EXISTS (SELECT 1
               FROM event_exercises ee
               JOIN exercises attached ON attached.id = ee.exercise_id
               WHERE ee.event_id = sqlc.arg(event_id)
                 AND ee.status = 0
                 AND (attached.id = ex.id OR attached.forked_from_exercise_id = ex.id
                   OR ex.forked_from_exercise_id = attached.id)) = (sqlc.arg(attached)::text = 'yes'))
ORDER BY ex.scope DESC, lower(published.name), ex.id
LIMIT 100;

-- name: ListEventCatalogTags :many
-- Tags of the exercises ListEventCatalog offers this event (published,
-- non-archived, usable by the viewer), most used first. An empty prefix returns
-- the most used. Prefix matching is literal (%, _ are not LIKE wildcards) and
-- case-insensitive.
SELECT tag::text AS tag, count(DISTINCT ex.id)::bigint AS exercise_count
FROM exercises AS ex
JOIN exercise_versions published
     ON published.id = exercise_usable_version(ex.id, sqlc.arg(viewer_id)::uuid, sqlc.arg(event_id))
CROSS JOIN LATERAL unnest(published.tags) AS tag
WHERE ex.published_version_id IS NOT NULL
  AND ex.archived_at IS NULL
  AND exercise_usable_by(ex.id, sqlc.arg(viewer_id)::uuid, sqlc.arg(event_id))
  AND (sqlc.arg(prefix)::text = ''
    OR left(tag, char_length(sqlc.arg(prefix)::text)) = lower(sqlc.arg(prefix)::text))
GROUP BY tag
ORDER BY exercise_count DESC, tag ASC
LIMIT sqlc.arg(limit_val);

-- name: UpdateEventExercisePlacement :one
-- The place of an active big task in the event: its order and how it opens and closes.
UPDATE event_exercises
SET sort_order = sqlc.arg(sort_order),
    open_mode  = sqlc.arg(open_mode),
    open_at    = sqlc.narg(open_at),
    close_at   = sqlc.narg(close_at),
    open_after_seconds  = sqlc.narg(open_after_seconds),
    close_after_seconds = sqlc.narg(close_after_seconds),
    -- A setting left out of the call stays.
    shown_before_open = COALESCE(sqlc.narg(shown_before_open), shown_before_open),
    kept_after_close  = CASE WHEN sqlc.arg(set_kept)::boolean THEN sqlc.narg(kept_after_close) ELSE kept_after_close END,
    -- A press of the button stays while the mode stays "by the button"; any other mode has none.
    opened_at  = CASE WHEN sqlc.arg(open_mode)::smallint = 2 THEN opened_at END
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0
RETURNING *;

-- name: OpenEventExercise :one
-- The press of the button: the clock of the database, once. A task that is already open (or not "by the button", or not
-- active) matches no row; the caller reads it then.
UPDATE event_exercises
SET opened_at = now()
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0
  AND open_mode = 2
  AND opened_at IS NULL
RETURNING *;

-- name: LockEventExercisesOfEvent :many
-- Serializes the writers of the "after" links of one event: the cycle check reads the whole graph.
SELECT id
FROM event_exercises
WHERE event_id = sqlc.arg(event_id)
ORDER BY id
FOR UPDATE;

-- name: ListEventExerciseAfter :many
-- The living links only: both big tasks are still in the event.
SELECT a.event_exercise_id, a.after_id
FROM event_exercise_after a
         JOIN event_exercises later ON later.id = a.event_exercise_id AND later.status <> 2
         JOIN event_exercises earlier ON earlier.id = a.after_id AND earlier.status <> 2
WHERE a.event_id = sqlc.arg(event_id)
ORDER BY a.event_exercise_id, a.after_id;

-- name: DeleteEventExerciseAfterLinks :exec
-- Every link of a big task that leaves the event: what it waited for and what waited for it.
DELETE
FROM event_exercise_after
WHERE event_id = sqlc.arg(event_id)
  AND (event_exercise_id = sqlc.arg(event_exercise_id) OR after_id = sqlc.arg(event_exercise_id));

-- name: SetEventExerciseSortOrder :execrows
UPDATE event_exercises
SET sort_order = sqlc.arg(sort_order)
WHERE id = sqlc.arg(id)
  AND event_id = sqlc.arg(event_id)
  AND status = 0;

-- name: DeleteEventExerciseAfter :exec
DELETE
FROM event_exercise_after
WHERE event_id = sqlc.arg(event_id)
  AND event_exercise_id = sqlc.arg(event_exercise_id);

-- name: CreateEventExerciseAfter :exec
INSERT INTO event_exercise_after (event_id, event_exercise_id, after_id)
VALUES (sqlc.arg(event_id), sqlc.arg(event_exercise_id), sqlc.arg(after_id));

-- name: GetModuleVersionForEvent :one
-- The version of the module the person may connect to the event now (none: they may not), and whether they have it by
-- their own grounds, with every published version.
SELECT COALESCE(exercise_usable_version(sqlc.arg(exercise_id), sqlc.arg(user_id), sqlc.arg(event_id)),
                '00000000-0000-0000-0000-000000000000')::uuid AS version_id,
       exercise_usable_directly(sqlc.arg(exercise_id), sqlc.arg(user_id), sqlc.arg(event_id))::boolean AS directly;
