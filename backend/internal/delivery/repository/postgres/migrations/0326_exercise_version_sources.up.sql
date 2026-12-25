-- The source code a module was built from, kept with a version as one private packed file:
-- {"file": uuid, "hash": text, "files": int, "size": bigint}. Its file is held by a reference of its own kind, never
-- 'exercise_version': a reference of that kind makes a file downloadable by every reader of the module.
ALTER TABLE exercise_versions
    ADD COLUMN sources jsonb;

-- The reference follows the column whatever writes the row (copy, checkpoint, restore, cascade delete), so the media GC
-- keeps the file exactly as long as some version holds it.
CREATE FUNCTION exercise_version_sources_reference() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    IF TG_OP = 'UPDATE' AND NEW.sources IS NOT DISTINCT FROM OLD.sources THEN
        RETURN NULL;
    END IF;
    IF TG_OP <> 'INSERT' THEN
        DELETE FROM file_references WHERE ref_type = 'exercise_sources' AND ref_id = OLD.id;
    END IF;
    IF TG_OP <> 'DELETE' AND NEW.sources IS NOT NULL THEN
        INSERT INTO file_references (ref_type, ref_id, file_id)
        VALUES ('exercise_sources', NEW.id, (NEW.sources ->> 'file')::uuid)
        ON CONFLICT DO NOTHING;
    END IF;
    RETURN NULL;
END
$$;

CREATE TRIGGER exercise_version_sources AFTER INSERT OR UPDATE OR DELETE ON exercise_versions
    FOR EACH ROW EXECUTE FUNCTION exercise_version_sources_reference();

CREATE OR REPLACE FUNCTION exercise_status(p_draft_version_id uuid, p_published_version_id uuid, p_archived boolean,
                                          p_draft_visible boolean)
    RETURNS text LANGUAGE sql STABLE AS $$
SELECT CASE
    WHEN p_archived THEN 'archived'
    WHEN p_published_version_id IS NULL THEN CASE WHEN p_draft_version_id IS NULL THEN 'none' ELSE 'draft_only' END
    WHEN p_draft_version_id IS NULL OR NOT p_draft_visible THEN 'published'
    WHEN COALESCE((SELECT d.variants <> p.variants OR d.admin_note <> p.admin_note
                      OR d.name <> p.name OR d.description <> p.description OR d.tags <> p.tags
                      OR d.sources->>'hash' IS DISTINCT FROM p.sources->>'hash'
                   FROM exercise_versions d, exercise_versions p
                   WHERE d.id = p_draft_version_id AND p.id = p_published_version_id), false) THEN 'changed'
    ELSE 'published' END
$$;
