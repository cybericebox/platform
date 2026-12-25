CREATE OR REPLACE FUNCTION exercise_status(p_draft_version_id uuid, p_published_version_id uuid, p_archived boolean,
                                          p_draft_visible boolean)
    RETURNS text LANGUAGE sql STABLE AS $$
SELECT CASE
    WHEN p_archived THEN 'archived'
    WHEN p_published_version_id IS NULL THEN CASE WHEN p_draft_version_id IS NULL THEN 'none' ELSE 'draft_only' END
    WHEN p_draft_version_id IS NULL OR NOT p_draft_visible THEN 'published'
    WHEN COALESCE((SELECT d.variants <> p.variants OR d.admin_note <> p.admin_note
                      OR d.name <> p.name OR d.description <> p.description OR d.tags <> p.tags
                   FROM exercise_versions d, exercise_versions p
                   WHERE d.id = p_draft_version_id AND p.id = p_published_version_id), false) THEN 'changed'
    ELSE 'published' END
$$;

DROP TRIGGER exercise_version_sources ON exercise_versions;
DROP FUNCTION exercise_version_sources_reference();
DELETE FROM file_references WHERE ref_type = 'exercise_sources';
ALTER TABLE exercise_versions
    DROP COLUMN sources;
