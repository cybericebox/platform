-- Platform analytics "Catalog summary": the state of the catalog modules now, and who wrote, published and offered
-- in the period [from_at, to_at). Only counts: no module and no person is named. The catalog is exercises of scope 0.

-- name: GetPlatformAnalyticsCatalog :one
-- Modules and waiting offers are as of now; the rest belongs to the period. never_used are the published modules no
-- event has ever taken. An author is a person who created or changed a version in the period. waiting_oldest_at is
-- 'epoch' without a waiting offer; the medians are seconds, -1 without a sample.
WITH modules AS (
    SELECT e.id, e.published_version_id, e.archived_at
    FROM exercises e
    WHERE e.scope = 0
), versions AS (
    SELECT v.exercise_id, v.created_by, v.updated_by, v.created_at, v.updated_at, v.published_at
    FROM exercise_versions v
    JOIN modules m ON m.id = v.exercise_id
), authors AS (
    SELECT created_by AS person FROM versions
    WHERE created_at >= sqlc.arg(from_at)::timestamptz AND created_at < sqlc.arg(to_at)::timestamptz
    UNION
    SELECT updated_by FROM versions
    WHERE updated_at >= sqlc.arg(from_at)::timestamptz AND updated_at < sqlc.arg(to_at)::timestamptz
), published AS (
    SELECT COALESCE(updated_by, created_by) AS person
    FROM versions
    WHERE published_at >= sqlc.arg(from_at)::timestamptz AND published_at < sqlc.arg(to_at)::timestamptz
), first_published AS (
    SELECT exercise_id
    FROM versions
    WHERE published_at IS NOT NULL
    GROUP BY exercise_id
    HAVING min(published_at) >= sqlc.arg(from_at)::timestamptz AND min(published_at) < sqlc.arg(to_at)::timestamptz
), offers AS (
    SELECT p.status, p.proposed_at, p.decided_at, m.archived_at
    FROM exercise_proposals p
    JOIN modules m ON m.id = p.exercise_id
), waiting AS (
    SELECT proposed_at FROM offers WHERE status = 0 AND archived_at IS NULL
), decided AS (
    SELECT status, EXTRACT(EPOCH FROM (decided_at - proposed_at)) AS secs
    FROM offers
    WHERE status <> 0 AND decided_at >= sqlc.arg(from_at)::timestamptz AND decided_at < sqlc.arg(to_at)::timestamptz
)
SELECT (SELECT count(*) FROM modules WHERE archived_at IS NULL AND published_version_id IS NOT NULL)::bigint AS published,
       (SELECT count(*) FROM modules WHERE archived_at IS NULL AND published_version_id IS NULL)::bigint     AS draft,
       (SELECT count(*) FROM modules WHERE archived_at IS NOT NULL)::bigint                                  AS archived,
       (SELECT count(*) FROM modules m
        WHERE m.archived_at IS NULL AND m.published_version_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM event_exercises ee WHERE ee.exercise_id = m.id))::bigint             AS never_used,
       (SELECT count(person) FROM authors)::bigint                                                           AS active_authors,
       (SELECT count(DISTINCT person) FROM published)::bigint                                                AS publishing_authors,
       (SELECT count(*) FROM published)::bigint                                                              AS versions_published,
       (SELECT count(*) FROM first_published)::bigint                                                        AS modules_first_published,
       (SELECT count(*) FROM waiting)::bigint                                                                AS waiting,
       COALESCE((SELECT min(proposed_at) FROM waiting), 'epoch'::timestamptz)::timestamptz                   AS waiting_oldest_at,
       COALESCE((SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM (sqlc.arg(now)::timestamptz - proposed_at))))
                 FROM waiting), -1)::bigint                                                                  AS waiting_median_secs,
       (SELECT count(*) FROM offers
        WHERE proposed_at >= sqlc.arg(from_at)::timestamptz AND proposed_at < sqlc.arg(to_at)::timestamptz)::bigint AS offered,
       (SELECT count(*) FROM decided WHERE status = 1)::bigint                                               AS accepted,
       (SELECT count(*) FROM decided WHERE status = 2)::bigint                                               AS declined,
       (SELECT count(*) FROM decided WHERE status = 3)::bigint                                               AS returned,
       (SELECT count(*) FROM decided WHERE status = 4)::bigint                                               AS withdrawn,
       -- What the author took back was not decided by anyone: it has no decision time.
       COALESCE((SELECT round(percentile_cont(0.5) WITHIN GROUP (ORDER BY secs)) FROM decided WHERE status IN (1, 2, 3)),
                -1)::bigint                                                                                  AS decision_median_secs;
