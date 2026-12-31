-- name: CreateExercise :one
-- Timestamps come from the domain factory, not DB defaults.
INSERT INTO exercises (id, name, description, tags, created_at, created_by, updated_at, updated_by,
                       scope, owner_event_id, access_level, origin_event_id, forked_from_exercise_id, forked_from_version_id)
VALUES (sqlc.arg(id), sqlc.arg(name), sqlc.arg(description), sqlc.arg(tags), sqlc.arg(created_at), sqlc.arg(created_by),
        sqlc.arg(updated_at), sqlc.arg(updated_by), sqlc.arg(scope), sqlc.narg(owner_event_id), sqlc.arg(access_level),
        sqlc.narg(origin_event_id), sqlc.narg(forked_from_exercise_id), sqlc.narg(forked_from_version_id))
RETURNING *;

-- name: GetExerciseByID :one
SELECT *
FROM exercises
WHERE id = $1;

-- name: UpdateExercise :execrows
-- Policy/audit write. Authored metadata and version pointers belong to the
-- lifecycle CTEs; writing a loaded copy here could revert a concurrent publish.
-- created_at/created_by are immutable.
UPDATE exercises
SET archived_at = sqlc.narg(archived_at),
    access_level = sqlc.arg(access_level),
    updated_at  = sqlc.arg(updated_at),
    updated_by  = sqlc.arg(updated_by)
WHERE id = sqlc.arg(id)
  -- Optimistic lock: 0 rows means "modified since read" (or gone).
  AND updated_at IS NOT DISTINCT FROM sqlc.arg(expected_updated_at);

-- name: DeleteExercise :execrows
DELETE
FROM exercises
WHERE id = $1;

-- Shared list filters (keep the four list/count queries in sync):
-- scope '' | catalog | event; event_ids keeps exercises relevant to ANY of
-- the events (owned by one, or a catalog exercise available to one) — with
-- scope 'catalog' that is "available to any", with 'event' "owned by any";
-- viewer_id set = a non-admin who sees only what they may read.

-- name: ListExercisesCursor :many
SELECT sqlc.embed(exercises),
       COALESCE(visible.name, exercises.name)::text AS visible_name,
       COALESCE(visible.description, exercises.description)::text AS visible_description,
       COALESCE(visible.tags, exercises.tags)::text[] AS visible_tags,
       exercise_status(draft_version_id, published_version_id, archived_at IS NOT NULL,
                       sqlc.narg(viewer_id)::uuid IS NULL OR scope = 1
                           OR exercise_draft_open_to(exercises.id, sqlc.narg(viewer_id)::uuid))::text AS status
FROM exercises
LEFT JOIN exercise_versions visible ON visible.id = CASE
    WHEN sqlc.narg(viewer_id)::uuid IS NULL OR exercises.scope = 1
                           OR exercise_draft_open_to(exercises.id, sqlc.narg(viewer_id)::uuid)
        THEN COALESCE(exercises.draft_version_id, exercises.published_version_id)
    ELSE exercise_public_version(exercises.id, sqlc.narg(viewer_id)::uuid) END
WHERE (sqlc.arg(search)::text = '' OR COALESCE(visible.name, exercises.name) ILIKE '%' || sqlc.arg(search)::text || '%'
    OR COALESCE(visible.description, exercises.description) ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (coalesce(cardinality(sqlc.arg(tags)::text[]), 0) = 0 OR COALESCE(visible.tags, exercises.tags) && sqlc.arg(tags)::text[])
  AND (CASE WHEN sqlc.arg(archived)::text = 'only' THEN archived_at IS NOT NULL ELSE archived_at IS NULL END)
  AND (sqlc.arg(scope)::text = '' OR (sqlc.arg(scope)::text = 'catalog' AND scope = 0)
    OR (sqlc.arg(scope)::text = 'event' AND scope = 1))
  AND (COALESCE(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR owner_event_id = ANY (sqlc.arg(event_ids)::uuid[])
    OR (scope = 0 AND EXISTS (SELECT 1
                              FROM event_exercises ee
                              WHERE ee.exercise_id = exercises.id AND ee.status = 0
                                AND ee.event_id = ANY (sqlc.arg(event_ids)::uuid[]))))
  AND (sqlc.arg(infrastructure)::text = ''
    OR COALESCE(exercise_variants_have_infrastructure(visible.variants), false) = (sqlc.arg(infrastructure)::text = 'yes'))
  AND (coalesce(cardinality(sqlc.arg(fits)::text[]), 0) = 0 OR exercise_version_fit(COALESCE(exercise_public_version(exercises.id, sqlc.narg(viewer_id)::uuid),
        CASE WHEN jsonb_path_exists(visible.variants, '$[0].tasks[*]') THEN visible.id END)) = ANY (sqlc.arg(fits)::text[]))
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(exercises.id, sqlc.narg(viewer_id)::uuid))
  AND (exercises.created_at, exercises.id) < (sqlc.arg(cursor_created_at)::timestamptz, sqlc.arg(cursor_id)::uuid)
ORDER BY exercises.created_at DESC, exercises.id DESC
LIMIT sqlc.arg(limit_val);

-- name: CountExercises :one
SELECT count(*)
FROM exercises
LEFT JOIN exercise_versions visible ON visible.id = CASE
    WHEN sqlc.narg(viewer_id)::uuid IS NULL OR exercises.scope = 1
                           OR exercise_draft_open_to(exercises.id, sqlc.narg(viewer_id)::uuid)
        THEN COALESCE(exercises.draft_version_id, exercises.published_version_id)
    ELSE exercise_public_version(exercises.id, sqlc.narg(viewer_id)::uuid) END
WHERE (sqlc.arg(search)::text = '' OR COALESCE(visible.name, exercises.name) ILIKE '%' || sqlc.arg(search)::text || '%'
    OR COALESCE(visible.description, exercises.description) ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (coalesce(cardinality(sqlc.arg(tags)::text[]), 0) = 0 OR COALESCE(visible.tags, exercises.tags) && sqlc.arg(tags)::text[])
  AND (CASE WHEN sqlc.arg(archived)::text = 'only' THEN archived_at IS NOT NULL ELSE archived_at IS NULL END)
  AND (sqlc.arg(scope)::text = '' OR (sqlc.arg(scope)::text = 'catalog' AND scope = 0)
    OR (sqlc.arg(scope)::text = 'event' AND scope = 1))
  AND (COALESCE(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR owner_event_id = ANY (sqlc.arg(event_ids)::uuid[])
    OR (scope = 0 AND EXISTS (SELECT 1
                              FROM event_exercises ee
                              WHERE ee.exercise_id = exercises.id AND ee.status = 0
                                AND ee.event_id = ANY (sqlc.arg(event_ids)::uuid[]))))
  AND (sqlc.arg(infrastructure)::text = ''
    OR COALESCE(exercise_variants_have_infrastructure(visible.variants), false) = (sqlc.arg(infrastructure)::text = 'yes'))
  AND (coalesce(cardinality(sqlc.arg(fits)::text[]), 0) = 0 OR exercise_version_fit(COALESCE(exercise_public_version(exercises.id, sqlc.narg(viewer_id)::uuid),
        CASE WHEN jsonb_path_exists(visible.variants, '$[0].tasks[*]') THEN visible.id END)) = ANY (sqlc.arg(fits)::text[]))
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(exercises.id, sqlc.narg(viewer_id)::uuid));

-- name: ListExercisesPage :many
-- status is the single derived catalog status (exercise_status); the working
-- copy counts only for readers who may see it (admins, members of the owner
-- event) — for the others a catalog exercise is simply "published".
-- tags: any of them; tags_all: every one of them; tags_none: none of them.
-- statuses: any of them (empty: every status). archived: exclude | only | any.
-- difficulty_min/max: the rounded average level 1..5, inclusive (0: no bound); difficulties: that level is any of
-- them (empty: any).
WITH listed AS (SELECT e.id,
                       COALESCE(version.name, e.name)::text AS visible_name,
                       COALESCE(version.description, e.description)::text AS visible_description,
                       COALESCE(version.tags, e.tags)::text[] AS visible_tags,
                       exercise_status(e.draft_version_id, e.published_version_id, e.archived_at IS NOT NULL,
                                       sqlc.narg(viewer_id)::uuid IS NULL OR e.scope = 1
                           OR exercise_draft_open_to(e.id, sqlc.narg(viewer_id)::uuid))::text AS status,
                       version.avg_difficulty,
                       -- Subtasks of the first variant (the same content as the difficulty); NULL without a variant.
                       CASE
                           WHEN jsonb_typeof(version.variants -> 0) = 'object'
                               THEN CASE
                                        WHEN jsonb_typeof(version.variants -> 0 -> 'tasks') = 'array'
                                            THEN jsonb_array_length(version.variants -> 0 -> 'tasks')
                                        ELSE 0 END
                           END AS task_count,
                       -- Their names, in order (empty without a variant).
                       COALESCE(ARRAY(SELECT COALESCE(task.value ->> 'name', '')
                                      FROM jsonb_array_elements(CASE
                                                                    WHEN jsonb_typeof(version.variants -> 0 -> 'tasks') = 'array'
                                                                        THEN version.variants -> 0 -> 'tasks'
                                                                    ELSE '[]'::jsonb END) WITH ORDINALITY AS task(value, position)
                                      ORDER BY task.position), '{}')::text[] AS task_names,
                       -- How many variants the visible snapshot has; NULL without a snapshot.
                       CASE WHEN jsonb_typeof(version.variants) = 'array' THEN jsonb_array_length(version.variants) END AS variant_count,
                       COALESCE(btrim(concat_ws(' ', author.first_name, author.last_name)), '')::text AS author_name,
                       author.id AS author_id,
                       -- How many wide recipients the module is open to (today: all events).
                       (exercise_wide_version(e.id) IS NOT NULL)::int AS open_to_count
                FROM exercises e
                -- The whole actor-visible snapshot: working for full readers, published for public readers.
                LEFT JOIN exercise_versions version ON version.id = CASE WHEN sqlc.narg(viewer_id)::uuid IS NULL OR e.scope = 1
                           OR exercise_draft_open_to(e.id, sqlc.narg(viewer_id)::uuid)
                    THEN COALESCE(e.draft_version_id, e.published_version_id) ELSE exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid) END
                -- The author of a catalog module is who owns it now (its creator stays history); a module of an event keeps
                -- the one who created it.
                LEFT JOIN users author ON author.id = CASE WHEN e.scope = 0
                    THEN (SELECT g.subject_id
                          FROM module_access_grants g
                          WHERE g.exercise_id = e.id AND g.role_key = 'module_owner' AND g.subject_type = 'user'
                          LIMIT 1)
                    ELSE e.created_by END
                WHERE (coalesce(cardinality(sqlc.arg(open_to)::text[]), 0) = 0
                    OR ('events' = ANY (sqlc.arg(open_to)::text[]) AND exercise_wide_version(e.id) IS NOT NULL)
                    OR ('none' = ANY (sqlc.arg(open_to)::text[]) AND exercise_wide_version(e.id) IS NULL))
                  AND (sqlc.arg(search)::text = '' OR COALESCE(version.name, e.name) ILIKE '%' || sqlc.arg(search)::text || '%'
                    OR COALESCE(version.description, e.description) ILIKE '%' || sqlc.arg(search)::text || '%')
                  AND (coalesce(cardinality(sqlc.arg(tags)::text[]), 0) = 0 OR COALESCE(version.tags, e.tags) && sqlc.arg(tags)::text[])
                  AND (coalesce(cardinality(sqlc.arg(tags_all)::text[]), 0) = 0 OR COALESCE(version.tags, e.tags) @> sqlc.arg(tags_all)::text[])
                  AND (coalesce(cardinality(sqlc.arg(tags_none)::text[]), 0) = 0 OR NOT COALESCE(version.tags, e.tags) && sqlc.arg(tags_none)::text[])
                  AND (coalesce(cardinality(sqlc.arg(author_ids)::uuid[]), 0) = 0 OR author.id = ANY (sqlc.arg(author_ids)::uuid[]))
                  AND (CASE sqlc.arg(archived)::text
                           WHEN 'only' THEN e.archived_at IS NOT NULL
                           WHEN 'any' THEN true
                           ELSE e.archived_at IS NULL END)
                  AND (sqlc.arg(scope)::text = '' OR (sqlc.arg(scope)::text = 'catalog' AND e.scope = 0)
                    OR (sqlc.arg(scope)::text = 'event' AND e.scope = 1))
                  AND (COALESCE(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR e.owner_event_id = ANY (sqlc.arg(event_ids)::uuid[])
                    OR (e.scope = 0 AND EXISTS (SELECT 1
                                                FROM event_exercises ee
                                                WHERE ee.exercise_id = e.id AND ee.status = 0
                                                  AND ee.event_id = ANY (sqlc.arg(event_ids)::uuid[]))))
                  AND (sqlc.arg(infrastructure)::text = ''
                    OR COALESCE(exercise_variants_have_infrastructure(version.variants), false) = (sqlc.arg(infrastructure)::text = 'yes'))
                  -- The level shown is the rounded average; a task without one never passes a range.
                  AND (sqlc.arg(difficulty_min)::int = 0 OR round(version.avg_difficulty) >= sqlc.arg(difficulty_min)::int)
                  AND (sqlc.arg(difficulty_max)::int = 0 OR round(version.avg_difficulty) <= sqlc.arg(difficulty_max)::int)
                  AND (coalesce(cardinality(sqlc.arg(difficulties)::int[]), 0) = 0 OR round(version.avg_difficulty)::int = ANY (sqlc.arg(difficulties)::int[]))
                  AND (coalesce(cardinality(sqlc.arg(fits)::text[]), 0) = 0 OR exercise_version_fit(COALESCE(exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid),
                      CASE WHEN jsonb_path_exists(version.variants, '$[0].tasks[*]') THEN version.id END)) = ANY (sqlc.arg(fits)::text[]))
                  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(e.id, sqlc.narg(viewer_id)::uuid)))
SELECT sqlc.embed(exercises), listed.status, listed.author_name, listed.author_id,
       listed.visible_name, listed.visible_description, listed.visible_tags,
       -- NULL scans badly into float64: the flag says whether there is one.
       (listed.avg_difficulty IS NOT NULL)::boolean AS has_avg_difficulty,
       COALESCE(listed.avg_difficulty, 0)::float8    AS avg_difficulty,
       (listed.task_count IS NOT NULL)::boolean      AS has_task_count,
       COALESCE(listed.task_count, 0)::int           AS task_count,
       listed.task_names,
       (listed.variant_count IS NOT NULL)::boolean   AS has_variant_count,
       COALESCE(listed.variant_count, 0)::int        AS variant_count
FROM listed
JOIN exercises USING (id)
WHERE (coalesce(cardinality(sqlc.arg(statuses)::text[]), 0) = 0 OR listed.status = ANY (sqlc.arg(statuses)::text[]))
ORDER BY
  CASE WHEN sqlc.arg(sort_by)::text = 'name' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(listed.visible_name) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'name' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(listed.visible_name) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'tags' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(array_to_string(listed.visible_tags, ',')) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'tags' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(array_to_string(listed.visible_tags, ',')) END DESC,
  -- Status rank: none < draft_only < changed < published < archived.
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'asc' THEN
    array_position(ARRAY ['none', 'draft_only', 'changed', 'published', 'archived'], listed.status) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'status' AND sqlc.arg(sort_dir)::text = 'desc' THEN
    array_position(ARRAY ['none', 'draft_only', 'changed', 'published', 'archived'], listed.status) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'openTo' AND sqlc.arg(sort_dir)::text = 'asc' THEN listed.open_to_count END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'openTo' AND sqlc.arg(sort_dir)::text = 'desc' THEN listed.open_to_count END DESC,
  -- Unnamed authors and tasks without a difficulty or a variant come last in both directions.
  CASE WHEN sqlc.arg(sort_by)::text = 'author' THEN listed.author_name = '' END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'author' AND sqlc.arg(sort_dir)::text = 'asc' THEN lower(listed.author_name) END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'author' AND sqlc.arg(sort_dir)::text = 'desc' THEN lower(listed.author_name) END DESC,
  CASE WHEN sqlc.arg(sort_by)::text = 'subtasks' AND sqlc.arg(sort_dir)::text = 'asc' THEN listed.task_count END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'subtasks' AND sqlc.arg(sort_dir)::text = 'desc' THEN listed.task_count END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'variants' AND sqlc.arg(sort_dir)::text = 'asc' THEN listed.variant_count END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'variants' AND sqlc.arg(sort_dir)::text = 'desc' THEN listed.variant_count END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'difficulty' AND sqlc.arg(sort_dir)::text = 'asc' THEN listed.avg_difficulty END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'difficulty' AND sqlc.arg(sort_dir)::text = 'desc' THEN listed.avg_difficulty END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort_by)::text = 'updated' AND sqlc.arg(sort_dir)::text = 'asc' THEN updated_at END ASC,
  CASE WHEN sqlc.arg(sort_by)::text = 'updated' AND sqlc.arg(sort_dir)::text = 'desc' THEN updated_at END DESC,
  exercises.updated_at DESC, exercises.id DESC
LIMIT sqlc.arg(limit_val) OFFSET sqlc.arg(offset_val);

-- name: CountExercisesPage :one
WITH listed AS (SELECT e.id,
                       COALESCE(version.name, e.name)::text AS visible_name,
                       COALESCE(version.description, e.description)::text AS visible_description,
                       COALESCE(version.tags, e.tags)::text[] AS visible_tags,
                       exercise_status(e.draft_version_id, e.published_version_id, e.archived_at IS NOT NULL,
                                       sqlc.narg(viewer_id)::uuid IS NULL OR e.scope = 1
                           OR exercise_draft_open_to(e.id, sqlc.narg(viewer_id)::uuid))::text AS status,
                       version.avg_difficulty,
                       -- Subtasks of the first variant (the same content as the difficulty); NULL without a variant.
                       CASE
                           WHEN jsonb_typeof(version.variants -> 0) = 'object'
                               THEN CASE
                                        WHEN jsonb_typeof(version.variants -> 0 -> 'tasks') = 'array'
                                            THEN jsonb_array_length(version.variants -> 0 -> 'tasks')
                                        ELSE 0 END
                           END AS task_count,
                       -- Their names, in order (empty without a variant).
                       COALESCE(ARRAY(SELECT COALESCE(task.value ->> 'name', '')
                                      FROM jsonb_array_elements(CASE
                                                                    WHEN jsonb_typeof(version.variants -> 0 -> 'tasks') = 'array'
                                                                        THEN version.variants -> 0 -> 'tasks'
                                                                    ELSE '[]'::jsonb END) WITH ORDINALITY AS task(value, position)
                                      ORDER BY task.position), '{}')::text[] AS task_names,
                       COALESCE(btrim(concat_ws(' ', author.first_name, author.last_name)), '')::text AS author_name
                FROM exercises e
                -- The whole actor-visible snapshot: working for full readers, published for public readers.
                LEFT JOIN exercise_versions version ON version.id = CASE WHEN sqlc.narg(viewer_id)::uuid IS NULL OR e.scope = 1
                           OR exercise_draft_open_to(e.id, sqlc.narg(viewer_id)::uuid)
                    THEN COALESCE(e.draft_version_id, e.published_version_id) ELSE exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid) END
                -- The author of a catalog module is who owns it now (its creator stays history); a module of an event keeps
                -- the one who created it.
                LEFT JOIN users author ON author.id = CASE WHEN e.scope = 0
                    THEN (SELECT g.subject_id
                          FROM module_access_grants g
                          WHERE g.exercise_id = e.id AND g.role_key = 'module_owner' AND g.subject_type = 'user'
                          LIMIT 1)
                    ELSE e.created_by END
                WHERE (coalesce(cardinality(sqlc.arg(open_to)::text[]), 0) = 0
                    OR ('events' = ANY (sqlc.arg(open_to)::text[]) AND exercise_wide_version(e.id) IS NOT NULL)
                    OR ('none' = ANY (sqlc.arg(open_to)::text[]) AND exercise_wide_version(e.id) IS NULL))
                  AND (sqlc.arg(search)::text = '' OR COALESCE(version.name, e.name) ILIKE '%' || sqlc.arg(search)::text || '%'
                    OR COALESCE(version.description, e.description) ILIKE '%' || sqlc.arg(search)::text || '%')
                  AND (coalesce(cardinality(sqlc.arg(tags)::text[]), 0) = 0 OR COALESCE(version.tags, e.tags) && sqlc.arg(tags)::text[])
                  AND (coalesce(cardinality(sqlc.arg(tags_all)::text[]), 0) = 0 OR COALESCE(version.tags, e.tags) @> sqlc.arg(tags_all)::text[])
                  AND (coalesce(cardinality(sqlc.arg(tags_none)::text[]), 0) = 0 OR NOT COALESCE(version.tags, e.tags) && sqlc.arg(tags_none)::text[])
                  AND (coalesce(cardinality(sqlc.arg(author_ids)::uuid[]), 0) = 0 OR author.id = ANY (sqlc.arg(author_ids)::uuid[]))
                  AND (CASE sqlc.arg(archived)::text
                           WHEN 'only' THEN e.archived_at IS NOT NULL
                           WHEN 'any' THEN true
                           ELSE e.archived_at IS NULL END)
                  AND (sqlc.arg(scope)::text = '' OR (sqlc.arg(scope)::text = 'catalog' AND e.scope = 0)
                    OR (sqlc.arg(scope)::text = 'event' AND e.scope = 1))
                  AND (COALESCE(cardinality(sqlc.arg(event_ids)::uuid[]), 0) = 0 OR e.owner_event_id = ANY (sqlc.arg(event_ids)::uuid[])
                    OR (e.scope = 0 AND EXISTS (SELECT 1
                                                FROM event_exercises ee
                                                WHERE ee.exercise_id = e.id AND ee.status = 0
                                                  AND ee.event_id = ANY (sqlc.arg(event_ids)::uuid[]))))
                  AND (sqlc.arg(infrastructure)::text = ''
                    OR COALESCE(exercise_variants_have_infrastructure(version.variants), false) = (sqlc.arg(infrastructure)::text = 'yes'))
                  -- The level shown is the rounded average; a task without one never passes a range.
                  AND (sqlc.arg(difficulty_min)::int = 0 OR round(version.avg_difficulty) >= sqlc.arg(difficulty_min)::int)
                  AND (sqlc.arg(difficulty_max)::int = 0 OR round(version.avg_difficulty) <= sqlc.arg(difficulty_max)::int)
                  AND (coalesce(cardinality(sqlc.arg(difficulties)::int[]), 0) = 0 OR round(version.avg_difficulty)::int = ANY (sqlc.arg(difficulties)::int[]))
                  AND (coalesce(cardinality(sqlc.arg(fits)::text[]), 0) = 0 OR exercise_version_fit(COALESCE(exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid),
                      CASE WHEN jsonb_path_exists(version.variants, '$[0].tasks[*]') THEN version.id END)) = ANY (sqlc.arg(fits)::text[]))
                  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(e.id, sqlc.narg(viewer_id)::uuid)))
SELECT count(*)
FROM listed
WHERE (coalesce(cardinality(sqlc.arg(statuses)::text[]), 0) = 0 OR listed.status = ANY (sqlc.arg(statuses)::text[]));

-- name: ListExerciseAuthors :many
-- The authors of the exercises the viewer may read (viewer_id NULL: every exercise), by use, for the author filter.
-- Only the first and last name, never the email; search matches either; ids (non-empty) keeps only those authors
-- (the names of the chosen ones).
SELECT author.id,
       COALESCE(btrim(concat_ws(' ', author.first_name, author.last_name)), '')::text AS name,
       count(*)::bigint                                                             AS exercise_count
FROM exercises e
JOIN users author ON author.id = CASE WHEN e.scope = 0
    THEN (SELECT g.subject_id
          FROM module_access_grants g
          WHERE g.exercise_id = e.id AND g.role_key = 'module_owner' AND g.subject_type = 'user'
          LIMIT 1)
    ELSE e.created_by END
WHERE (sqlc.arg(search)::text = ''
    OR concat_ws(' ', author.first_name, author.last_name) ILIKE '%' || sqlc.arg(search)::text || '%')
  AND (coalesce(cardinality(sqlc.arg(ids)::uuid[]), 0) = 0 OR author.id = ANY (sqlc.arg(ids)::uuid[]))
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(e.id, sqlc.narg(viewer_id)::uuid))
GROUP BY author.id, author.first_name, author.last_name
ORDER BY exercise_count DESC, lower(COALESCE(btrim(concat_ws(' ', author.first_name, author.last_name)), '')), author.id
LIMIT sqlc.arg(limit_val);

-- name: ListExerciseTags :many
-- Tags of existing exercises by use; an empty prefix returns the most used.
-- Prefix matching is literal (%, _ are not LIKE wildcards) and
-- case-insensitive. viewer_id set = count only exercises the viewer may read.
SELECT tag::text AS tag, count(DISTINCT e.id)::bigint AS exercise_count
FROM exercises AS e
LEFT JOIN exercise_versions version ON version.id = CASE WHEN sqlc.narg(viewer_id)::uuid IS NULL OR e.scope = 1
                           OR exercise_draft_open_to(e.id, sqlc.narg(viewer_id)::uuid)
    THEN COALESCE(e.draft_version_id, e.published_version_id) ELSE exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid) END
CROSS JOIN LATERAL unnest(COALESCE(version.tags, e.tags)) AS tag
WHERE (sqlc.arg(prefix)::text = ''
    OR left(tag, char_length(sqlc.arg(prefix)::text)) = lower(sqlc.arg(prefix)::text))
  AND (sqlc.narg(viewer_id)::uuid IS NULL OR exercise_readable_by(e.id, sqlc.narg(viewer_id)::uuid))
GROUP BY tag
ORDER BY exercise_count DESC, tag ASC
LIMIT sqlc.arg(limit_val);

-- name: ExerciseDraftDiffersFromPublished :one
-- jsonb equality is semantic (key order and whitespace are irrelevant), so a
-- working copy re-saved or restored with the published content compares
-- equal. Zero rows when either pointer is NULL: those cases are decided by
-- the domain (Exercise.HasUnpublishedChanges) without asking.
-- label is deliberately not compared: it names snapshots, never content.
SELECT (d.variants <> p.variants OR d.admin_note <> p.admin_note
    OR d.name <> p.name OR d.description <> p.description OR d.tags <> p.tags OR d.narrative <> p.narrative OR d.expected_minutes <> p.expected_minutes
    OR d.sources->>'hash' IS DISTINCT FROM p.sources->>'hash')::boolean AS differs
FROM exercises e
JOIN exercise_versions d ON d.id = e.draft_version_id
JOIN exercise_versions p ON p.id = e.published_version_id
WHERE e.id = sqlc.arg(exercise_id);

-- name: ListExerciseUsageEvents :many
-- Events that reference any version of the exercise through any attachment
-- revision (active or superseded), each once. Name is the platform-facing
-- internal name (falls back to the public one). Archived uses the same rule
-- as the events list: the archive instant has passed.
SELECT ev.id,
       COALESCE(NULLIF(ev.internal_name, ''), ev.name)::text AS name,
       (ev.archive_at IS NOT NULL AND ev.archive_at <= sqlc.arg(now)::timestamptz)::boolean AS archived
FROM events ev
WHERE EXISTS (SELECT 1
              FROM event_exercises ee
              WHERE ee.event_id = ev.id
                AND ee.exercise_id = sqlc.arg(exercise_id))
ORDER BY lower(COALESCE(NULLIF(ev.internal_name, ''), ev.name)), ev.id;

-- name: ListExercisesEventAccess :many
-- The "selected events" of a page of exercises in one query, with the
-- platform-facing event name.
SELECT access.exercise_id,
       access.event_id,
       COALESCE(NULLIF(ev.internal_name, ''), ev.name)::text AS event_name
FROM exercise_event_access access
JOIN events ev ON ev.id = access.event_id
WHERE access.exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[])
ORDER BY access.exercise_id, lower(COALESCE(NULLIF(ev.internal_name, ''), ev.name)), ev.id;

-- name: DeleteExerciseEventAccess :exec
DELETE
FROM exercise_event_access
WHERE exercise_id = sqlc.arg(exercise_id);

-- name: InsertExerciseEventAccess :exec
INSERT INTO exercise_event_access (exercise_id, event_id)
SELECT sqlc.arg(exercise_id), unnest(sqlc.arg(event_ids)::uuid[])
ON CONFLICT DO NOTHING;

-- name: IsExerciseReadableBy :one
SELECT exercise_readable_by(sqlc.arg(exercise_id), sqlc.arg(viewer_id))::boolean;

-- name: IsExerciseUsableBy :one
-- Whether the person may connect the module to the event.
SELECT exercise_usable_by(sqlc.arg(exercise_id), sqlc.arg(user_id), sqlc.arg(event_id))::boolean;

-- name: GetExerciseInfrastructure :one
SELECT exercise_has_infrastructure(sqlc.arg(exercise_id))::boolean;

-- name: ListExerciseCardExtras :many
-- Card decorations for a page of exercises in one query: owner event name,
-- fork source name, infrastructure, a pending proposal and the sources of the working copy (shown to editors only).
SELECT e.id,
       working.sources,
       COALESCE(NULLIF(owner.internal_name, ''), owner.name, '')::text AS owner_event_name,
       COALESCE(source_version.name, source.name, '')::text AS forked_from_name,
       COALESCE(exercise_variants_have_infrastructure(seen.variants), false)::boolean AS infrastructure,
       -- The mark (competition, not_for_events or none) is of the published version; a module never published has that of its draft (none while the draft has
       -- no task), which the caller shows only to whoever sees the draft.
       COALESCE(NULLIF(exercise_version_fit(COALESCE(exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid),
           CASE WHEN jsonb_path_exists(working.variants, '$[0].tasks[*]') THEN working.id END)), 'mixed'), '')::text AS fit,
       (e.published_version_id IS NULL)::boolean AS of_draft,
       -- The name of the first task checked by the state of the lab, which makes the module not for events.
       COALESCE((SELECT jsonb_path_query_first(v.variants, '$[0].tasks[*] ? (exists(@.check.state ? (@.type() == "object"))).name') #>> '{}'
                 FROM exercise_versions v WHERE v.id = COALESCE(exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid), e.draft_version_id)), '')::text AS state_task,
       proposal.id AS pending_proposal_id,
       (exercise_wide_version(e.id) IS NOT NULL)::boolean AS open_to_all,
       (sqlc.narg(viewer_id)::uuid IS NOT NULL AND NOT exercise_readable_directly(e.id, sqlc.narg(viewer_id)::uuid))::boolean AS wide_only
FROM exercises e
LEFT JOIN events owner ON owner.id = e.owner_event_id
LEFT JOIN exercises source ON source.id = e.forked_from_exercise_id
LEFT JOIN exercise_versions source_version ON source_version.id = e.forked_from_version_id
LEFT JOIN exercise_proposals proposal ON proposal.exercise_id = e.id AND proposal.status = 0
LEFT JOIN exercise_versions working ON working.id = COALESCE(e.draft_version_id, e.published_version_id)
LEFT JOIN exercise_versions seen ON seen.id = COALESCE(exercise_public_version(e.id, sqlc.narg(viewer_id)::uuid), e.draft_version_id)
WHERE e.id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ListFileExerciseIDs :many
-- Exercises whose versions reference a file (attachment download policy).
SELECT DISTINCT version.exercise_id
FROM file_references reference
JOIN exercise_versions version ON version.id = reference.ref_id
WHERE reference.file_id = sqlc.arg(file_id)
  AND reference.ref_type = sqlc.arg(ref_type);

-- name: IsFileInPublishedExerciseVersion :one
-- A reader of the published version only downloads the files that version names, not those of drafts and older copies.
SELECT EXISTS (SELECT 1
               FROM file_references reference
                        JOIN exercise_versions version ON version.id = reference.ref_id
               WHERE reference.file_id = sqlc.arg(file_id)
                 AND reference.ref_type = sqlc.arg(ref_type)
                 AND version.exercise_id = sqlc.arg(exercise_id)
                 AND version.id = sqlc.arg(version_id));

-- name: ListFileOwners :many
-- Who uploaded each of the files: an exercise draft may attach only files its author uploaded or the exercise
-- already holds.
SELECT id, created_by
FROM files
WHERE id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ListFileContentTypes :many
-- The stored type of each of the files: the cover of a version must be a raster picture.
SELECT id, content_type
FROM files
WHERE id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ListUserNames :many
-- First and last name of the authors an exercise response shows (never the email).
SELECT id, first_name, last_name
FROM users
WHERE id = ANY (sqlc.arg(ids)::uuid[]);

-- name: ListExerciseEventsByIDs :many
-- The events of the exercises app rights summary.
SELECT ev.id,
       COALESCE(NULLIF(ev.internal_name, ''), ev.name)::text AS name,
       ev.tag, ev.infrastructure_allowed
FROM events ev
WHERE ev.id = ANY (sqlc.arg(ids)::uuid[])
ORDER BY lower(COALESCE(NULLIF(ev.internal_name, ''), ev.name)), ev.id;

-- name: ArchiveEventExercises :exec
-- Event deletion archives the exercises the event owns (same transaction as
-- the delete; the owner pointer is then nulled by the foreign key).
UPDATE exercises
SET archived_at = COALESCE(archived_at, sqlc.arg(now)::timestamptz),
    updated_at  = sqlc.arg(now)::timestamptz
WHERE owner_event_id = sqlc.arg(event_id);

-- name: CreateExerciseProposal :one
INSERT INTO exercise_proposals (id, exercise_id, status, note, proposed_by, proposed_at, version_id, base_version_id)
VALUES (sqlc.arg(id), sqlc.arg(exercise_id), 0, sqlc.arg(note), sqlc.narg(proposed_by), sqlc.arg(proposed_at),
        sqlc.arg(version_id), exercise_wide_version(sqlc.arg(exercise_id)))
RETURNING *;

-- name: GetExerciseProposal :one
SELECT *
FROM exercise_proposals
WHERE id = sqlc.arg(id);

-- name: DecideExerciseProposal :execrows
UPDATE exercise_proposals
SET status        = sqlc.arg(status),
    decided_by    = sqlc.narg(decided_by),
    decided_at    = sqlc.arg(decided_at),
    decision_note = sqlc.arg(decision_note)
WHERE id = sqlc.arg(id)
  AND status = 0;

-- name: ListExerciseProposals :many
-- The proposals, newest first: of one status, of one module, or one alone. The versions are numbered as published ones.
SELECT proposal.*,
       source.name::text AS exercise_name,
       COALESCE(NULLIF(btrim(concat_ws(' ', person.first_name, person.last_name)), ''), person.email, '')::text AS proposed_by_name,
       COALESCE(btrim(concat_ws(' ', decider.first_name, decider.last_name)), '')::text AS decided_by_name,
       exercise_version_number(proposal.version_id)::integer AS version_number,
       offered.published_at AS version_at
FROM exercise_proposals proposal
JOIN exercises source ON source.id = proposal.exercise_id
LEFT JOIN users person ON person.id = proposal.proposed_by
LEFT JOIN users decider ON decider.id = proposal.decided_by
LEFT JOIN exercise_versions offered ON offered.id = proposal.version_id
WHERE (sqlc.narg(status)::smallint IS NULL OR proposal.status = sqlc.narg(status)::smallint)
  AND (sqlc.narg(exercise_id)::uuid IS NULL OR proposal.exercise_id = sqlc.narg(exercise_id)::uuid)
  AND (sqlc.narg(id)::uuid IS NULL OR proposal.id = sqlc.narg(id)::uuid)
ORDER BY proposal.proposed_at DESC, proposal.id DESC
LIMIT 200;

-- name: OpenModuleToAllEvents :exec
-- The accepted version goes into the one "all events" line of the module's list of recipients.
INSERT INTO module_access_grants (exercise_id, subject_type, subject_id, role_key, granted_by, reason, version_id)
VALUES (sqlc.arg(exercise_id), 'all_events', '00000000-0000-0000-0000-000000000000', 'module_uses',
        sqlc.narg(granted_by), 'accepted proposal', sqlc.arg(version_id))
ON CONFLICT (exercise_id, subject_type, subject_id, role_key)
    DO UPDATE SET version_id = excluded.version_id,
                  granted_by = excluded.granted_by,
                  granted_at = now();

-- name: CloseModuleToAllEvents :execrows
DELETE
FROM module_access_grants
WHERE exercise_id = sqlc.arg(exercise_id)
  AND subject_type = 'all_events';

-- name: GetModuleOpenToAllEvents :one
-- What "all events" has of the module, and the latest published version beside it.
SELECT g.version_id::uuid                                        AS version_id,
       g.granted_at,
       exercise_version_number(g.version_id)::integer            AS version_number,
       exercise_version_number(e.published_version_id)::integer  AS latest_number,
       (g.version_id IS DISTINCT FROM e.published_version_id)::boolean AS behind,
       accepted.published_at AS version_at,
       latest.published_at AS latest_version_at
FROM module_access_grants g
         JOIN exercises e ON e.id = g.exercise_id
         LEFT JOIN exercise_versions accepted ON accepted.id = g.version_id
         LEFT JOIN exercise_versions latest ON latest.id = e.published_version_id
WHERE g.exercise_id = sqlc.arg(exercise_id)
  AND g.subject_type = 'all_events';

-- name: GetEventInfrastructureAllowed :one
SELECT infrastructure_allowed
FROM events
WHERE id = sqlc.arg(id);

-- name: ListModuleAuthors :many
-- Who owns each of the catalog modules now; a module left without an author has no row.
SELECT exercise_id, subject_id AS user_id
FROM module_access_grants
WHERE exercise_id = ANY (sqlc.arg(exercise_ids)::uuid[])
  AND role_key = 'module_owner'
  AND subject_type = 'user';

-- name: AnyCatalogModule :one
-- Whether any of the modules is a catalog one.
SELECT EXISTS (SELECT 1 FROM exercises WHERE id = ANY (sqlc.arg(exercise_ids)::uuid[]) AND scope = 0);

-- name: GetExerciseViewerVersion :one
-- Which published version the person sees of the module (none: nothing published for them), and whether they reach it
-- only through "all events".
SELECT COALESCE(exercise_public_version(sqlc.arg(exercise_id), sqlc.arg(viewer_id)), '00000000-0000-0000-0000-000000000000')::uuid AS version_id,
       (NOT exercise_readable_directly(sqlc.arg(exercise_id), sqlc.arg(viewer_id)))::boolean AS wide_only;

-- name: GetExerciseVersionNumber :one
SELECT exercise_version_number(sqlc.arg(version_id))::integer;
